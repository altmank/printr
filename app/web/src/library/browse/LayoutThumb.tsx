import { layout as layOut, type Layout, type Template } from '@p1l/core';
import { useMemo } from 'react';
import { getLayout } from '@/library/catalog';
import { labelDims, TemplateThumb } from '@/render';
import { cx } from '@/ui';
import s from './LayoutThumb.module.css';

export interface LayoutThumbProps {
  layout: Layout;
  /** Hide the zone-name tags (tiny thumbnails). */
  hideNames?: boolean;
  className?: string;
}

/** An empty label with the layout's zones drawn over it as dashed boxes with name tags. Any media size. */
export function LayoutThumb({ layout, hideNames, className }: LayoutThumbProps) {
  const template = useMemo<Template>(
    () => ({ schema: 'p1l-template/1', id: 'preview/layout', name: layout.name, media: layout.media, layout: layout.id, elements: [] }),
    [layout],
  );
  // Zones resolved to dots by core (percent/edge-anchored zone fields are never read raw).
  const zones = useMemo(
    () => layOut(template, {}, { getLayout: (id) => (id === layout.id ? layout : getLayout(id)) }).zones,
    [template, layout],
  );
  const { width, height } = labelDims(layout.media);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div className={cx(s.root, className)}>
      <TemplateThumb template={template} />
      <svg className={s.zones} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
        {zones.map((z) => (
          <rect key={z.id} x={z.x + 1} y={z.y + 1} width={Math.max(0, z.w - 2)} height={Math.max(0, z.h - 2)} rx={6} ry={6} />
        ))}
      </svg>
      {!hideNames && (
        <div className={s.tags} aria-hidden>
          {zones.map((z) => (
            <span
              key={z.id}
              className={s.tag}
              style={{ left: pct(z.x, width), top: pct(z.y, height), maxWidth: pct(z.w, width) }}
            >
              {z.name ?? z.id}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
