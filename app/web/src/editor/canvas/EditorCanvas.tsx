/**
 * The designer canvas: the label's exact 1-bit bitmap on the desk, magnified with crisp pixels, plus a screen-space
 * overlay (selection, handles, zones, guides) and optional mm rulers. Reads and writes the editor store.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { STICK_HINT_ENABLED, StickBands, StickHint, useMediaQuery } from '@/ui';
import { useEditor, useEditorStore } from '../model/context';
import { insertElement, parseInsertKind } from '../model/commands';
import { labelSize } from '../model/geometry';
import { INSERT_MIME } from '../panels/insert/insertHelpers';
import type { Guide } from '../model/snap';
import { Overlay } from './Overlay';
import { Rulers, RULER_SIZE } from './Rulers';
import { InlineTextEditor } from './InlineTextEditor';
import { useCanvasGestures } from './useCanvasGestures';
import { useLabelBitmap } from './useLabelBitmap';
import { centerAt, fitView, isUserZoomed, registerViewport } from './view';
import { paintSize, screenView, useDevicePixelRatio } from './transform';
import { NO_INSETS, toLabel, type Insets } from './viewMath';
import s from './EditorCanvas.module.css';

export interface EditorCanvasProps {
  /** mm rulers along the top and left (desktop). */
  rulers?: boolean;
  /** Right-click or long-press: the element under the pointer (null = empty label) and the client position. */
  onContextMenu?: (id: string | null, x: number, y: number) => void;
  /** Screen px covered by floating chrome; fitting keeps the label clear of them. */
  insets?: Insets;
  /** `fit` (default): fit the label and keep fitting on resize until the user zooms. A number: fixed zoom, centred. */
  view?: 'fit' | number;
  /** The 1 mm (8-dot) grid on the paper. */
  grid?: boolean;
  /** Static guides drawn like live smart guides (showcase). */
  guides?: readonly Guide[];
  /** False: a read-only canvas without pointer handling. Default true. */
  interactive?: boolean;
}

const NO_GUIDES: readonly Guide[] = [];

export function EditorCanvas({
  rulers = false, onContextMenu, insets = NO_INSETS, view: viewMode = 'fit', grid = false, guides = NO_GUIDES, interactive = true,
}: EditorCanvasProps) {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const view = useEditor((st) => st.view);
  const selection = useEditor((st) => st.selection);
  const hoverId = useEditor((st) => st.hoverId);
  const editingTextId = useEditor((st) => st.editingTextId);
  const paperMode = useEditor((st) => st.paper);
  const coarse = useMediaQuery('(pointer: coarse)');
  const wellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const printDots = useEditor((st) => st.printDots);
  const dpr = useDevicePixelRatio();
  const dots = paperMode || printDots;
  const stick = useEditor((st) => st.render.stick);
  useLabelBitmap(canvasRef, doc, editingTextId, { dots, scale: view.zoom * dpr }, (render) => store.setUi({ render }));
  const overflow = useEditor((st) => st.render.overflow);
  const sv = screenView(view, dpr);

  const ruler = rulers ? RULER_SIZE : 0;
  const { top, right, bottom, left } = insets;
  const label = labelSize(doc);

  // Track the well size; fit (or centre a fixed zoom) on mount, resize and label-size changes until the user zooms.
  useLayoutEffect(() => {
    const el = wellRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (size.w === 0 || size.h === 0) return;
    registerViewport(store, size, { top: top + ruler, right, bottom, left: left + ruler });
    if (viewMode !== 'fit') centerAt(store, viewMode);
    else if (!isUserZoomed(store)) fitView(store);
  }, [store, size, top, right, bottom, left, ruler, viewMode, label.w, label.h]);

  const gestures = useCanvasGestures({ store, wellRef, interactive, editable: !paperMode, onContextMenu });

  // Insert tiles dragged from the panel drop where the pointer is.
  const acceptsDrop = interactive && !paperMode;
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!acceptsDrop || !e.dataTransfer.types.includes(INSERT_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const kind = acceptsDrop ? parseInsertKind(e.dataTransfer.getData(INSERT_MIME)) : undefined;
    const well = wellRef.current;
    if (!kind || !well) return;
    e.preventDefault();
    const r = well.getBoundingClientRect();
    const at = toLabel(screenView(store.getState().view, dpr), e.clientX - r.left, e.clientY - r.top);
    insertElement(store, kind, { x: Math.round(at.x), y: Math.round(at.y) });
    well.focus();
  };

  const paint = paintSize(label, view.zoom, dpr);
  const paperStyle: CSSProperties = {
    width: paint.cssW,
    height: paint.cssH,
    transform: `translate(${sv.panX}px, ${sv.panY}px)`,
  };
  const deskStyle = { '--ruler': `${RULER_SIZE}px` } as CSSProperties;

  return (
    <div
      ref={wellRef}
      className={s.desk}
      style={deskStyle}
      data-testid="editor-canvas"
      data-cursor={gestures.cursor}
      tabIndex={interactive ? -1 : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className={s.paper} style={paperStyle}>
        <canvas ref={canvasRef} className={s.bitmap} data-testid="canvas-label" data-look={dots ? 'dots' : 'smooth'} />
        {dots && <StickBands bands={stick} heightDots={label.h} />}
      </div>
      {STICK_HINT_ENABLED && interactive && stick.length > 0 && (
        <div className={s.stickLine} style={{ left: sv.panX, top: sv.panY + paint.cssH + 10, width: Math.max(paint.cssW, 280) }}>
          <StickHint bands={stick} />
        </div>
      )}
      {!paperMode && (
        <Overlay
          doc={doc}
          view={sv}
          dpr={dpr}
          selection={selection}
          hoverId={interactive ? hoverId : null}
          editingTextId={editingTextId}
          grid={grid}
          guides={gestures.guides.length > 0 ? gestures.guides : guides}
          marquee={gestures.marquee}
          ghost={gestures.ghost}
          showSize={gestures.showSize}
          coarse={coarse}
          handles={interactive}
          overflow={overflow}
        />
      )}
      {!paperMode && editingTextId && <InlineTextEditor key={editingTextId} id={editingTextId} />}
      {rulers && !paperMode && <Rulers view={sv} size={size} label={label} selection={selection} doc={doc} />}
    </div>
  );
}
