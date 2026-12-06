import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { cx } from '@/ui';
import { buildLayout, moveIndex, visibleRange, type GridLayout, type GridMove, type GridSection } from './gridLayout';
import { displayName, iconSource, parseIconId, svgDataUri } from './iconSource';
import s from './IconPicker.module.css';

const HEADER_H = 28;
const OVERSCAN = 2;

const KEY_MOVES: Readonly<Record<string, GridMove>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'home',
  End: 'end',
  PageUp: 'pageUp',
  PageDown: 'pageDown',
};

export interface IconGridProps {
  sections: readonly GridSection[];
  /** Flat index of the roving active cell (shown in the preview), or -1. */
  activeIndex: number;
  onActiveChange: (index: number) => void;
  onPick: (id: string) => void;
  current?: string | undefined;
  /** Smallest cell edge in px; cells stretch to fill the width. */
  minCell: number;
  /** Tap on the active cell picks it (touch); otherwise double-click picks. */
  tapToPick: boolean;
  /** For an icon whose set isn't loaded yet: a short set label to show instead of fetching it. Null: fetch it. */
  deferredLabel?: ((iconId: string) => string | null) | undefined;
  'aria-label': string;
  ref?: Ref<HTMLDivElement>;
}

/** Windowed grid of icons: only the rows in view (plus overscan) are in the DOM. */
export function IconGrid({
  sections,
  activeIndex,
  onActiveChange,
  onPick,
  current,
  minCell,
  tapToPick,
  deferredLabel,
  ref,
  ...aria
}: IconGridProps) {
  const baseId = useId();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columns = Math.max(1, Math.floor(box.width / minCell));
  const cell = box.width > 0 ? Math.floor(box.width / columns) : minCell;
  const layout = useMemo(() => buildLayout(sections, columns, cell, HEADER_H), [sections, columns, cell]);
  const layoutRef = useRef<GridLayout>(layout);
  layoutRef.current = layout;

  // Keep the active cell in view when it moves. When the results change or the grid reflows, centre it instead
  // (the current icon opens in the middle of the grid, not clipped at an edge).
  const centerNext = useRef(true);
  useEffect(() => {
    centerNext.current = true;
  }, [sections, columns]);
  useEffect(() => {
    const el = scroller.current;
    const lay = layoutRef.current;
    if (!el) return;
    const rowIndex = lay.rowOfItem[activeIndex];
    const row = rowIndex === undefined ? undefined : lay.rows[rowIndex];
    if (!row || rowIndex === undefined) {
      el.scrollTop = 0;
      return;
    }
    const above = lay.rows[rowIndex - 1];
    const top = above?.kind === 'header' ? above.top : row.top;
    const outOfView = top < el.scrollTop || row.top + row.height > el.scrollTop + el.clientHeight;
    const center = centerNext.current;
    centerNext.current = false;
    if (center && outOfView) el.scrollTop = row.top + row.height / 2 - el.clientHeight / 2;
    else if (top < el.scrollTop) el.scrollTop = top;
    else if (row.top + row.height > el.scrollTop + el.clientHeight) el.scrollTop = row.top + row.height - el.clientHeight;
  }, [activeIndex, sections, columns]);

  const [first, last] = visibleRange(layout, scrollTop, box.height || 400, OVERSCAN);
  const visible = layout.rows.slice(first, last + 1);
  const cellId = (i: number) => `${baseId}-c${i}`;
  const activeRendered = visible.some((r) => r.kind === 'icons' && activeIndex >= r.start && activeIndex < r.end);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = KEY_MOVES[e.key];
    if (move) {
      e.preventDefault();
      const pageRows = Math.max(1, Math.floor((box.height || cell) / cell) - 1);
      const next = moveIndex(layout, activeIndex, move, pageRows);
      if (next >= 0) onActiveChange(next);
    } else if (e.key === 'Enter' || e.key === ' ') {
      const item = layout.items[activeIndex];
      if (item) {
        e.preventDefault();
        onPick(item.id);
      }
    }
  };

  return (
    <div
      ref={(el) => {
        scroller.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      role="grid"
      tabIndex={0}
      aria-rowcount={layout.iconRows}
      aria-colcount={layout.columns}
      aria-activedescendant={activeRendered ? cellId(activeIndex) : undefined}
      className={s.grid}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      onKeyDown={onKeyDown}
      {...aria}
    >
      <div className={s.gridInner} style={{ height: layout.height }} role="presentation">
        {visible.map((row) =>
          row.kind === 'header' ? (
            <div key={row.key} className={s.gridHeader} style={{ top: row.top, height: row.height }} aria-hidden>
              {row.label}
            </div>
          ) : (
            <div key={row.key} role="row" aria-rowindex={row.iconRow} className={s.gridRow} style={{ top: row.top, height: row.height }}>
              {layout.items.slice(row.start, row.end).map((item, col) => {
                const index = row.start + col;
                const active = index === activeIndex;
                return (
                  <IconCell
                    key={`${item.section}-${item.id}`}
                    id={cellId(index)}
                    iconId={item.id}
                    size={cell}
                    colIndex={col + 1}
                    active={active}
                    isCurrent={item.id === current}
                    recent={item.section === 'recent'}
                    deferred={deferredLabel?.(item.id) ?? null}
                    onClick={() => (active && tapToPick ? onPick(item.id) : onActiveChange(index))}
                    onDoubleClick={() => !tapToPick && onPick(item.id)}
                  />
                );
              })}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

interface IconCellProps {
  id: string;
  iconId: string;
  size: number;
  colIndex: number;
  active: boolean;
  isCurrent: boolean;
  recent: boolean;
  /** Set label shown until the icon's set loads; the cell doesn't fetch meanwhile. */
  deferred: string | null;
  onClick: () => void;
  onDoubleClick: () => void;
}

function IconCell({ id, iconId, size, colIndex, active, isCurrent, recent, deferred, onClick, onDoubleClick }: IconCellProps) {
  const svg = useIconSvg(iconId, deferred === null);
  const mask = svg ? `url("${svgDataUri(svg)}")` : null;
  const name = displayName(parseIconId(iconId)?.name ?? iconId);
  const label = [name, isCurrent && 'current', recent && 'recent'].filter(Boolean).join(', ');
  return (
    <div
      id={id}
      role="gridcell"
      aria-colindex={colIndex}
      aria-selected={active}
      aria-label={label}
      className={cx(s.cell, active && s.cellActive, isCurrent && s.cellCurrent)}
      style={{ width: size, height: size }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <span className={s.cellFace}>
        {mask ? (
          <span className={s.glyph} style={{ maskImage: mask, WebkitMaskImage: mask }} />
        ) : deferred !== null ? (
          <span className={s.glyphDeferred} aria-hidden>
            {deferred}
          </span>
        ) : (
          <span className={s.glyphLoading} />
        )}
      </span>
    </div>
  );
}

/** SVG markup for an icon id, from the source's cache when it has it. With `fetch` false it only reads the cache. */
export function useIconSvg(iconId: string | undefined, fetch = true): string | null {
  const [state, setState] = useState<{ id: string | undefined; svg: string | null }>(() => ({
    id: iconId,
    svg: iconId ? (iconSource.peekIconSvg(iconId) ?? null) : null,
  }));
  useEffect(() => {
    if (!iconId) return;
    const cached = iconSource.peekIconSvg(iconId);
    if (cached !== undefined) {
      setState({ id: iconId, svg: cached });
      return;
    }
    if (!fetch) return;
    let live = true;
    void iconSource.getIconSvg(iconId).then(
      (svg) => live && setState({ id: iconId, svg }),
      () => live && setState({ id: iconId, svg: null }),
    );
    return () => {
      live = false;
    };
  }, [iconId, fetch]);
  return state.id === iconId ? state.svg : (iconId ? (iconSource.peekIconSvg(iconId) ?? null) : null);
}
