import { useEffect, useRef, type CSSProperties } from 'react';
import { cx } from './cx';
import s from './misc.module.css';

export interface LabelThumbProps {
  /** Label size in dots (30×50 → 384×240; 50×80 → 384×640). Sets the aspect ratio. */
  widthDots: number;
  heightDots: number;
  /** A rendered label: a canvas to copy, or an image URL. null shows a loading shimmer. */
  src: HTMLCanvasElement | ImageBitmap | string | null;
  /** Smooth scaling instead of crisp dots (tiny grid thumbnails). */
  smooth?: boolean;
  alt: string;
  className?: string;
  style?: CSSProperties;
}

/** A label on paper: true aspect, paper shadow, crisp 1-bit dots. */
export function LabelThumb({ widthDots, heightDots, src, smooth, alt, className, style }: LabelThumbProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !src || typeof src === 'string') return;
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d')?.drawImage(src, 0, 0);
  }, [src]);
  return (
    <div
      className={cx(s.thumb, smooth && s.thumbSmooth, !src && s.thumbLoading, className)}
      style={{ ...style, '--aspect': `${widthDots} / ${heightDots}` } as CSSProperties}
      role="img"
      aria-label={alt}
      aria-busy={!src || undefined}
    >
      {typeof src === 'string' ? <img src={src} alt="" draggable={false} /> : src && <canvas ref={ref} />}
    </div>
  );
}
