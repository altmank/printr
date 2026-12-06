import { useMemo, useRef, useState, type DragEvent } from 'react';
import { mediaInfo, type Component, type Element, type Field, type FieldValues, type Template } from '@p1l/core';
import { TemplateThumb } from '@/render';
import { Button } from '@/ui';
import { COMPONENT_FIXTURES } from '../components/fixtures';
import { previewTemplate } from '../components/previewTemplate';
import s from './Showcase.module.css';

const LABEL = mediaInfo('30x50');
const MIME = 'application/x-p1l-component';

interface Placed {
  key: number;
  component: Component;
  x: number;
  y: number;
}

/** Inline each placed component as a group (fixtures aren't in the library catalog, so refs wouldn't resolve). */
function buildLabel(placed: readonly Placed[]): { template: Template; values: FieldValues } {
  const fields = new Map<string, Field>();
  const values: Record<string, string | number | boolean> = {};
  const elements: Element[] = placed.map((p) => {
    for (const f of p.component.params ?? []) fields.set(f.id, f);
    Object.assign(values, Object.fromEntries(Object.entries(p.component.samples?.[0]?.values ?? {}).filter((e): e is [string, string | number | boolean] => e[1] !== undefined)));
    // Fixtures place elements absolutely (no zones), so a group at the drop point is enough. Child ids are
    // prefixed so two instances of the same component don't collide.
    const children = p.component.elements.map((el) => ({ ...el, id: `p${p.key}-${el.id}` }) as Element);
    return { id: `p${p.key}`, type: 'group', x: p.x, y: p.y, w: p.component.size.w, h: p.component.size.h, children } as Element;
  });
  return {
    template: { schema: 'p1l-template/1', id: 'showcase/drag-demo', name: 'Drag demo', media: { size: '30x50' }, fields: [...fields.values()], elements },
    values,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Drag a library component from the tray onto a 30×50 label; the drop places an instance where it lands. */
export function ComponentDragDemo() {
  const components = useMemo(() => [...COMPONENT_FIXTURES.values()], []);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [over, setOver] = useState(false);
  const next = useRef(1);
  const canvas = useRef<HTMLDivElement>(null);

  const place = (c: Component, cx: number, cy: number) => {
    const x = clamp(Math.round(cx - c.size.w / 2), 0, Math.max(0, LABEL.width - c.size.w));
    const y = clamp(Math.round(cy - c.size.h / 2), 0, Math.max(0, LABEL.height - c.size.h));
    setPlaced((ps) => [...ps, { key: next.current++, component: c, x, y }]);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    const c = COMPONENT_FIXTURES.get(e.dataTransfer.getData(MIME));
    const box = canvas.current?.getBoundingClientRect();
    if (!c || !box) return;
    const k = LABEL.width / box.width;
    place(c, (e.clientX - box.left) * k, (e.clientY - box.top) * k);
  };

  const { template, values } = buildLabel(placed);
  return (
    <div className={s.dragDemo}>
      <ul className={s.tray} aria-label="Components">
        {components.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className={s.trayItem}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(MIME, c.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => place(c, LABEL.width / 2, LABEL.height / 2)}
              aria-label={`Add ${c.name}`}
            >
              <TemplateThumb template={previewTemplate(c)} eager className={s.trayThumb} />
              <span className={s.trayName}>{c.name}</span>
              <span className={s.trayMeta}>
                {(c.size.w / 8).toFixed(0)}×{(c.size.h / 8).toFixed(0)} mm · {c.params?.length ?? 0} params
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className={s.stage}>
        <div
          ref={canvas}
          className={s.dropLabel}
          data-over={over || undefined}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(MIME)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          aria-label="30 × 50 mm label. Drop components here."
        >
          <TemplateThumb template={template} values={values} eager crisp />
          {placed.length === 0 && <p className={s.dropHint}>Drag a component here, or click one</p>}
        </div>
        <div className={s.stageBar}>
          <span>
            {placed.length} placed · 30 × 50 mm · {LABEL.width} × {LABEL.height} dots
          </span>
          <Button size="sm" variant="ghost" disabled={placed.length === 0} onClick={() => setPlaced([])}>
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
