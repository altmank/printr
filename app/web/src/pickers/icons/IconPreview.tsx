import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, cx } from '@/ui';
import { useIconSvg } from './IconGrid';
import { displayName, parseIconId } from './iconSource';
import s from './IconPicker.module.css';
import { DOTS_PER_MM, rasterizeIcon } from './rasterize';

/** Preview size in printer dots (8 dots/mm → 8 mm). */
const PREVIEW_DOTS = 64;

export interface IconPreviewProps {
  iconId: string | undefined;
  /** Display name of the set (e.g. "Lucide"). */
  setName: string | undefined;
  onInsert: (id: string) => void;
  /** `strip`: compact row above the footer (phone). `pane`: side column (desktop). */
  layout: 'pane' | 'strip';
}

/** The active icon as it will print: rasterised at true size in dots, thresholded to 1 bit, shown 1× and magnified. */
export function IconPreview({ iconId, setName, onInsert, layout }: IconPreviewProps) {
  const svg = useIconSvg(iconId);
  const bitmap = useOneBit(svg);
  const parsed = iconId ? parseIconId(iconId) : null;
  // A phone strip has room for the 1× bitmap only (on a 2-3× screen that already shows each dot).
  const zooms = layout === 'pane' ? [4, 1] : [1];
  const mm = PREVIEW_DOTS / DOTS_PER_MM;

  if (!iconId || !parsed) {
    return (
      <div className={cx(s.preview, layout === 'strip' ? s.previewStrip : s.previewPane)}>
        <p className={s.previewHint}>Select an icon to see how it prints.</p>
      </div>
    );
  }

  return (
    <section className={cx(s.preview, layout === 'strip' ? s.previewStrip : s.previewPane)} aria-label="Print preview">
      <div className={s.previewImages}>
        {zooms.map((zoom) => (
          <figure key={zoom} className={s.previewFigure}>
            <div className={s.paper} style={{ width: PREVIEW_DOTS * zoom, height: PREVIEW_DOTS * zoom }}>
              {bitmap && (
                <img src={bitmap} alt="" width={PREVIEW_DOTS * zoom} height={PREVIEW_DOTS * zoom} className={s.pixelated} />
              )}
            </div>
            <figcaption className={s.caption}>{zoom}×</figcaption>
          </figure>
        ))}
      </div>
      <div className={s.previewMeta}>
        <h3 className={s.previewName}>{displayName(parsed.name)}</h3>
        <p className={s.previewSub}>
          {setName ?? parsed.set} · <code className={s.previewId}>{iconId}</code>
        </p>
        <p className={s.previewSize}>
          Prints at {mm} × {mm} mm ({PREVIEW_DOTS} × {PREVIEW_DOTS} dots)
        </p>
      </div>
      <Button variant="primary" icon={<Plus />} className={s.insert} onClick={() => onInsert(iconId)}>
        Insert
      </Button>
    </section>
  );
}

/** 1-bit PNG of the SVG at `PREVIEW_DOTS`, drawn in the `--dot` token colour. */
function useOneBit(svg: string | null): string | null {
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    if (!svg) return;
    let live = true;
    const dot = getComputedStyle(document.documentElement).getPropertyValue('--dot').trim() || 'black';
    void rasterizeIcon(svg, PREVIEW_DOTS, dot).then((next) => live && setPng(next));
    return () => {
      live = false;
    };
  }, [svg]);
  // keep showing the previous bitmap for the frame it takes to draw the next one
  return svg ? png : null;
}
