/**
 * Layout maths for the windowed icon grid: sections (optional header + icons) flattened into rows of fixed height,
 * the visible row window for a scroll position, and roving-cell keyboard moves. Pure, so it is unit-tested.
 */
export interface GridSection {
  readonly key: string;
  /** Header text; omitted for a lone section. */
  readonly label?: string;
  readonly ids: readonly string[];
}

export type GridRow =
  | { readonly kind: 'header'; readonly key: string; readonly label: string; readonly top: number; readonly height: number }
  | {
      readonly kind: 'icons';
      readonly key: string;
      readonly top: number;
      readonly height: number;
      /** Flat item range [start, end). */
      readonly start: number;
      readonly end: number;
      /** 1-based index among icon rows (aria-rowindex). */
      readonly iconRow: number;
      readonly section: string;
    };

export interface GridLayout {
  readonly rows: readonly GridRow[];
  /** Every item in display order; an item's flat index is its position here. */
  readonly items: readonly { readonly id: string; readonly section: string }[];
  /** Row index of each flat item. */
  readonly rowOfItem: readonly number[];
  readonly columns: number;
  readonly iconRows: number;
  readonly height: number;
}

export function buildLayout(sections: readonly GridSection[], columns: number, cell: number, headerHeight: number): GridLayout {
  const cols = Math.max(1, columns);
  const rows: GridRow[] = [];
  const items: { id: string; section: string }[] = [];
  const rowOfItem: number[] = [];
  let top = 0;
  let iconRows = 0;
  for (const section of sections) {
    if (section.ids.length === 0) continue;
    if (section.label) {
      rows.push({ kind: 'header', key: `h-${section.key}`, label: section.label, top, height: headerHeight });
      top += headerHeight;
    }
    for (let i = 0; i < section.ids.length; i += cols) {
      const start = items.length;
      for (const id of section.ids.slice(i, i + cols)) {
        rowOfItem.push(rows.length);
        items.push({ id, section: section.key });
      }
      iconRows += 1;
      rows.push({ kind: 'icons', key: `r-${section.key}-${i}`, top, height: cell, start, end: items.length, iconRow: iconRows, section: section.key });
      top += cell;
    }
  }
  return { rows, items, rowOfItem, columns: cols, iconRows, height: top };
}

/** First row whose bottom is below `y` (binary search over row tops). */
function rowAt(rows: readonly GridRow[], y: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid];
    if (row && row.top + row.height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Inclusive row range to render for a viewport, with `overscan` extra rows on each side. */
export function visibleRange(layout: GridLayout, scrollTop: number, viewport: number, overscan = 2): [number, number] {
  const n = layout.rows.length;
  if (n === 0) return [0, -1];
  const first = rowAt(layout.rows, Math.max(0, scrollTop));
  const last = rowAt(layout.rows, scrollTop + viewport - 1);
  return [Math.max(0, first - overscan), Math.min(n - 1, last + overscan)];
}

export type GridMove = 'left' | 'right' | 'up' | 'down' | 'home' | 'end' | 'pageUp' | 'pageDown';

/** Item index after a keyboard move. Up/down keep the column (clamped to a shorter row) and skip headers. */
export function moveIndex(layout: GridLayout, index: number, move: GridMove, pageRows = 1): number {
  const count = layout.items.length;
  if (count === 0) return -1;
  const at = Math.min(Math.max(index, 0), count - 1);
  switch (move) {
    case 'left':
      return Math.max(0, at - 1);
    case 'right':
      return Math.min(count - 1, at + 1);
    case 'home':
      return 0;
    case 'end':
      return count - 1;
    default: {
      const steps = move === 'up' || move === 'down' ? 1 : Math.max(1, pageRows);
      const dir = move === 'up' || move === 'pageUp' ? -1 : 1;
      const rowIndex = layout.rowOfItem[at] ?? 0;
      const row = layout.rows[rowIndex];
      if (!row || row.kind !== 'icons') return at;
      const col = at - row.start;
      let target = row;
      let r = rowIndex;
      for (let moved = 0; moved < steps; ) {
        r += dir;
        const next = layout.rows[r];
        if (!next) break;
        if (next.kind === 'icons') {
          target = next;
          moved += 1;
        }
      }
      return Math.min(target.start + col, target.end - 1);
    }
  }
}
