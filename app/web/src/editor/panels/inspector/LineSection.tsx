import { useMemo } from 'react';
import { ArrowHead, type LineElement } from '@p1l/core';
import { InspectorSection, LineStylePicker, Segmented, Select, type LineStyle } from '@/ui';
import { useEditor } from '../../model/context';
import { MmField, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import s from '../panels.module.css';
import { toMm } from '../units';
import { strokeStyleKey } from './ShapeSection';

const LINE_STYLES: readonly string[] = ['solid', 'dashed', 'dotted', 'double', 'dash-dot'];
const HEAD_LABELS: Record<ArrowHead, string> = { none: 'None', arrow: 'Arrow', open: 'Open arrow', triangle: 'Triangle', dot: 'Dot', bar: 'Bar' };
const HEADS = ArrowHead.options.map((h) => ({ value: h, label: HEAD_LABELS[h] }));

/** Lines: stroke, style, caps, arrowheads; length and angle readout. */
export function LineSection({ els }: { els: LineElement[] }) {
  const defaults = useEditor((st) => st.doc.defaults);
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const stroke = shared(els, (e) => e.stroke ?? defaults?.stroke ?? 2);
  const style = shared(els, (e) => strokeStyleKey(e.strokeStyle ?? defaults?.strokeStyle));
  const start = shared(els, (e) => e.arrowStart ?? 'none');
  const end = shared(els, (e) => e.arrowEnd ?? 'none');
  const hasHead = els.some((e) => (e.arrowStart ?? 'none') !== 'none' || (e.arrowEnd ?? 'none') !== 'none');
  const one = els.length === 1 ? els[0] : undefined;
  const len = one ? Math.hypot(one.x2 - one.x1, one.y2 - one.y1) : 0;
  const angle = one ? Math.round(((Math.atan2(one.y1 - one.y2, one.x2 - one.x1) * 180) / Math.PI + 360) % 360) : 0;
  const headSelect = (value: ArrowHead | null, key: 'arrowStart' | 'arrowEnd', label: string) => (
    <Select
      aria-label={label}
      value={value ?? ''}
      options={[...(value === null ? [{ value: '', label: 'Mixed' }] : []), ...HEADS]}
      onChange={(e) => e.target.value && patch({ [key]: e.target.value === 'none' ? undefined : e.target.value }, key, 'Arrowhead')}
    />
  );

  return (
    <InspectorSection title={els.length > 1 ? `Lines (${els.length})` : 'Line'}>
      {one && (
        <div className={s.readout} data-testid="inspector-line-measure">
          <span>{`Length ${toMm(len).toFixed(1)} mm`}</span>
          <span>{`Angle ${angle}°`}</span>
        </div>
      )}
      <Row testId="inspector-line-stroke" label="Stroke">
        <MmField label="Stroke width" prefix="W" dots={stroke} min={0.125} step={0.125} onDots={(v) => patch({ stroke: Math.max(1, v) }, 'stroke', 'Stroke width')} />
      </Row>
      <Row testId="inspector-line-style" label="Line style" fit>
        <LineStylePicker
          value={style !== null && LINE_STYLES.includes(style) ? (style as LineStyle) : null}
          onChange={(v) => patch({ strokeStyle: v === 'solid' ? undefined : v }, 'strokeStyle', 'Line style')}
        />
      </Row>
      <Row testId="inspector-line-cap" label="Ends">
        <Segmented
          aria-label="Line caps"
          full
          value={shared(els, (e) => e.cap ?? 'butt')}
          onChange={(v) => patch({ cap: v === 'butt' ? undefined : v }, 'cap', 'Line caps')}
          options={[
            { value: 'butt', label: 'Flat' },
            { value: 'round', label: 'Round' },
            { value: 'square', label: 'Square' },
          ]}
        />
      </Row>
      <Row testId="inspector-line-arrows" label="Arrows">
        {headSelect(start, 'arrowStart', 'Start arrowhead')}
        {headSelect(end, 'arrowEnd', 'End arrowhead')}
      </Row>
      {hasHead && (
        <Row testId="inspector-line-arrowsize" label="Arrow size">
          <MmField
            label="Arrowhead length"
            dots={shared(els, (e) => e.arrowSize ?? 4 * (e.stroke ?? defaults?.stroke ?? 2))}
            min={0.5}
            step={0.5}
            onDots={(v) => patch({ arrowSize: Math.max(1, v) }, 'arrowSize', 'Arrow size')}
          />
        </Row>
      )}
    </InspectorSection>
  );
}
