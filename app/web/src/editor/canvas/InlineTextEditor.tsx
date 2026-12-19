/**
 * Inline text editing on the canvas. The text itself stays drawn by core underneath (fit, wrap, clipping exactly as
 * printed); over it lies a textarea with invisible glyphs, laid out like the element (position, size, rotation, font,
 * alignment, the size core really used) so the caret and selection land on the drawn text. A mirror layer marks
 * `{field}` placeholders as chips and `{=expr}` computed values as "ƒ" chips. Typing is one coalesced undo step;
 * Esc, ⌘/Ctrl+Enter or blur commits.
 */
import { useEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { update } from '../model/commands';
import { useEditor, useEditorStore } from '../model/context';
import { laidOut } from '../model/geometry';
import { screenView, useDevicePixelRatio } from './transform';
import { cssTransform, fittedSize, fontFamily, fontWeight, innerBox, segments, type Measure } from './textStyle';
import s from './EditorCanvas.module.css';

let measureCtx: CanvasRenderingContext2D | null | undefined;

function canvasMeasure(font: (size: number) => string): Measure {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  const ctx = measureCtx;
  return (line, size) => {
    if (!ctx) return line.length * size * 0.55;
    ctx.font = font(size);
    return ctx.measureText(line).width;
  };
}

export function InlineTextEditor({ id }: { id: string }) {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const dpr = useDevicePixelRatio();
  const view = screenView(useEditor((st) => st.view), dpr);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const drawn = useEditor((st) => st.render.text.get(id));
  const le = laidOut(doc, id);
  const el = le?.element.type === 'text' ? le.element : undefined;

  useEffect(() => {
    const a = areaRef.current;
    if (!a) return;
    a.focus({ preventScroll: true });
    a.select();
  }, []);

  const finish = () => {
    store.endBurst();
    if (store.getState().editingTextId === id) store.setUi({ editingTextId: null });
  };

  const family = el ? fontFamily(el.font ?? le?.defaults?.font) : '';
  const weight = el ? fontWeight(el, le?.defaults) : 400;
  const italic = el?.italic ? 'italic ' : '';
  const measure = useMemo(() => canvasMeasure((size) => `${italic}${weight} ${size}px ${family}`), [italic, weight, family]);

  if (!le || !el) return null;

  // Core lays text out in the box, then turns it about the box centre: the editor does the same.
  const rot = ((le.rotation % 360) + 360) % 360;
  const bw = le.box.w;
  const bh = le.box.h;
  const inner = innerBox(el, { w: bw, h: bh });
  const fitted = fittedSize(el, le.defaults, inner, el.text, measure);
  // Prefer what core drew last (its fit is the truth); the estimate covers the first frame.
  const m = drawn ? { ...fitted, size: drawn.size, lines: Math.max(1, drawn.lines) } : fitted;
  const z = view.zoom;
  const lineH = m.size * m.lineHeight * z;
  const textH = lineH * m.lines;
  const valign = el.valign ?? 'top';
  const innerTop = inner.t * z + (valign === 'middle' ? (inner.h * z - textH) / 2 : valign === 'bottom' ? inner.h * z - textH : 0);
  const cx = view.panX + (le.box.x + le.box.w / 2) * z;
  const cy = view.panY + (le.box.y + le.box.h / 2) * z;
  const white = el.invert || (el.color ?? le.defaults?.color) === 'white';

  const wrapStyle: CSSProperties = {
    left: cx - (bw * z) / 2,
    top: cy - (bh * z) / 2,
    width: bw * z,
    height: bh * z,
    transform: rot ? `rotate(${rot}deg)` : undefined,
  };
  const textStyle: CSSProperties = {
    top: innerTop,
    left: inner.l * z,
    right: inner.r * z,
    height: textH,
    fontFamily: family,
    fontWeight: weight,
    fontStyle: el.italic ? 'italic' : 'normal',
    fontSize: m.size * z,
    lineHeight: `${lineH}px`,
    letterSpacing: (el.letterSpacing ?? 0) * z,
    textAlign: el.align === 'justify' ? 'left' : (el.align ?? 'left'),
    // Break where core breaks: only at newlines, or also at word ends (and inside a word too wide) when wrapping.
    whiteSpace: el.wrap ? 'pre-wrap' : 'pre',
    overflowWrap: el.wrap ? 'anywhere' : 'normal',
    textTransform: cssTransform(el.transform),
    textDecoration: [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].join(' ').trim() || 'none',
    caretColor: white ? 'var(--paper)' : 'var(--accent)',
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      finish();
    }
  };

  // The textarea lies over the mirror, so a computed chip's tooltip is set on the textarea while the pointer is on it.
  const onHover = (e: PointerEvent<HTMLTextAreaElement>) => {
    const chip = [...(mirrorRef.current?.querySelectorAll<HTMLElement>('[data-expr]') ?? [])].find((c) =>
      [...c.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom),
    );
    e.currentTarget.title = chip ? `Computed: = ${chip.dataset.expr}` : '';
  };

  return (
    <div className={s.textEditor} style={wrapStyle} data-ink={white ? 'white' : 'black'} onPointerDown={(e) => e.stopPropagation()}>
      <div ref={mirrorRef} className={s.textMirror} style={textStyle} aria-hidden>
        {segments(el.text).map((seg, i) =>
          !seg.field ? seg.text : seg.expr === undefined ? <span key={i} className={s.chip}>{seg.text}</span> : (
            <span key={i} className={`${s.chip} ${s.exprChip}`} data-expr={seg.expr}>{seg.text}</span>
          ),
        )}
      </div>
      <textarea
        ref={areaRef}
        className={s.textArea}
        style={textStyle}
        data-testid="inline-text-editor"
        aria-label="Edit text"
        spellCheck={false}
        value={el.text}
        onChange={(e) => update(store, [id], { text: e.target.value }, { coalesce: `type:${id}`, label: 'Edit text' })}
        onKeyDown={onKey}
        onPointerMove={onHover}
        onBlur={finish}
      />
    </div>
  );
}
