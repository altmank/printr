import { useMemo, type CSSProperties } from 'react';
import type { FieldValues, MediaSpec, Template } from '@p1l/core';
import { LabelThumb } from '@/ui';
import { labelDims } from './media';
import { useThumbnail } from './useThumbnail';

export interface TemplateThumbProps {
  template: Template;
  /** Field values to show (default: the template's first sample). */
  values?: FieldValues;
  /** Render scale (default 2). Thumbnails shown smaller than 384×scale px are smoothed on downscale. */
  scale?: number;
  /** Render immediately instead of when scrolled into view. */
  eager?: boolean;
  /** Draw dot-exact (pixelated) even when downscaled. Use for big previews at an integer zoom. */
  crisp?: boolean;
  /** Lay out on other stock than the template's own (History: the roll it was printed on). */
  media?: MediaSpec | undefined;
  className?: string;
  style?: CSSProperties;
}

/** A template rendered on paper (lazy, cached). The label's true aspect sets the height for a given width. */
export function TemplateThumb({ template, values, scale, eager, crisp, media, className, style }: TemplateThumbProps) {
  const { ref, label, error } = useThumbnail(template, values, {
    ...(scale ? { scale } : {}),
    ...(eager ? { eager } : {}),
    ...(media ? { media } : {}),
  });
  const m = labelDims(media ?? template.media);
  const fallback = useMemo(() => (error ? unavailable(m.width, m.height) : null), [error, m.width, m.height]);
  return (
    <div ref={ref} className={className} style={style} title={error ? `Preview unavailable: ${error.message}` : undefined}>
      <LabelThumb
        widthDots={m.width}
        heightDots={m.height}
        src={label?.canvas ?? fallback}
        smooth={!crisp}
        alt={error ? `${template.name} (preview unavailable)` : template.name}
      />
    </div>
  );
}

/** A failed render: blank paper with a faint frame, so the card stops loading and still reads as a label. */
function unavailable(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) return c;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, height);
  g.strokeStyle = '#d6d3cc';
  g.lineWidth = 4;
  g.setLineDash([12, 10]);
  g.strokeRect(16, 16, width - 32, height - 32);
  return c;
}
