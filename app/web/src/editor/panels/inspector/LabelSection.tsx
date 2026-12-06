import { DEFAULT_MARGIN_DOTS, MEDIA_SIZES, resolveMedia, type Orientation } from '@p1l/core';
import { Badge, InspectorSection, Segmented } from '@/ui';
import { setMedia } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { Caption, MmField, Row } from '../controls';
import s from '../panels.module.css';
import { insetNumber } from '../units';

const SIZES = Object.values(MEDIA_SIZES);

/** Nothing selected: the label itself (stock size, safe margin). */
export function LabelSection() {
  const store = useEditorStore();
  const media = useEditor((st) => st.doc.media);
  const info = resolveMedia(media);
  // Show what the guide and layout really use: core falls back to DEFAULT_MARGIN_DOTS when none is stored.
  const margin = insetNumber(media.margin ?? DEFAULT_MARGIN_DOTS);

  return (
    <InspectorSection title="Label">
      <Row testId="inspector-label-size" label="Size">
        <Segmented<string>
          aria-label="Label size"
          full
          value={media.size ?? null}
          onChange={(k) => k !== media.size && setMedia(store, k)}
          options={SIZES.map((m) => ({ value: m.key, label: m.label.replace(/ mm$/, ''), title: m.verified ? m.label : `${m.label} (experimental)` }))}
        />
      </Row>
      <Row testId="inspector-label-orientation" label="Direction">
        <Segmented<Orientation>
          aria-label="Orientation"
          full
          value={info?.orientation ?? 'portrait'}
          onChange={(o) => setMedia(store, { ...media, orientation: o === 'portrait' ? undefined : o })}
          options={[
            { value: 'portrait', label: 'Across', title: 'Design runs across the print head (as the label comes out)' },
            { value: 'landscape', label: 'Turned 90°', title: 'Design turned 90° onto the label: the canvas swaps width and length' },
          ]}
        />
      </Row>
      {info && !info.verified && (
        <div className={s.badgeLine} data-testid="inspector-label-experimental">
          <Badge tone="warning">Experimental</Badge>
          <span className={s.caption}>Not yet printed on real stock; the mapping may still change.</span>
        </div>
      )}
      <Row testId="inspector-label-margin" label="Margin">
        <MmField
          label="Safe margin"
          dots={margin}
          min={0}
          step={0.5}
          onDots={(v) =>
            store.transact(
              'Label margin',
              (d) => {
                d.media.margin = v;
              },
              { coalesce: 'inspector:label-margin' },
            )
          }
        />
      </Row>
      <Caption>
        {info
          ? `${info.label} · ${info.width} × ${info.height} dots. The margin is a guide; elements may go past it.`
          : 'Unknown label size: pick one above.'}
      </Caption>
    </InspectorSection>
  );
}
