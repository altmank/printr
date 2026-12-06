import { PanelBottom, PanelLeft, PanelRight, PanelTop } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { ShapeKind, type EllipseElement, type Fill, type RectElement, type ShapeElement, type StrokeStyle } from '@p1l/core';
import {
  IconButton, InspectorSection, LineStylePicker, NumberField, Select, Switch, SwatchPicker, type FillValue, type LineStyle,
} from '@/ui';
import { useEditor } from '../../model/context';
import { MmField, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import s from '../panels.module.css';
import { RadiusControl } from './RadiusControl';
import { SliderField } from './SliderField';

type Closed = RectElement | EllipseElement | ShapeElement;
type Side = 'top' | 'right' | 'bottom' | 'left';

const SWATCHES: FillValue[] = ['none', 'white', 'gray12', 'gray25', 'gray50', 'gray75', 'black'];
const PATTERNS = [
  { value: 'hatch', label: 'Hatch' },
  { value: 'hatch-reverse', label: 'Hatch (reverse)' },
  { value: 'crosshatch', label: 'Crosshatch' },
  { value: 'dots', label: 'Dots' },
  { value: 'stripes-h', label: 'Horizontal stripes' },
  { value: 'stripes-v', label: 'Vertical stripes' },
  { value: 'checker', label: 'Checker' },
] as const;
const LINE_STYLES: readonly string[] = ['solid', 'dashed', 'dotted', 'double', 'dash-dot'];
const SIDES: { side: Side; label: string; icon: ReactNode }[] = [
  { side: 'top', label: 'Top border', icon: <PanelTop /> },
  { side: 'right', label: 'Right border', icon: <PanelRight /> },
  { side: 'bottom', label: 'Bottom border', icon: <PanelBottom /> },
  { side: 'left', label: 'Left border', icon: <PanelLeft /> },
];
export const SHAPE_LABELS: Record<ShapeKind, string> = {
  triangle: 'Triangle', diamond: 'Diamond', pentagon: 'Pentagon', hexagon: 'Hexagon', octagon: 'Octagon', star: 'Star',
  chevron: 'Chevron', arrow: 'Arrow', warning: 'Warning sign', parallelogram: 'Parallelogram', trapezoid: 'Trapezoid',
  flag: 'Flag', checkbox: 'Checkbox', polygon: 'Polygon',
};

const fillKey = (f: Fill | undefined): string => (f === undefined ? 'none' : typeof f === 'string' ? f : 'custom');
export const strokeStyleKey = (st: StrokeStyle | undefined): string => (st === undefined ? 'solid' : typeof st === 'string' ? st : 'custom');

/** Rectangle, ellipse and preset shapes: fill, stroke, corner radius, borders, shape-specific knobs. */
export function ShapeSection({ els }: { els: Closed[] }) {
  const defaults = useEditor((st) => st.doc.defaults);
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const shapes = els.every((e) => e.type === 'shape') ? (els as ShapeElement[]) : null;
  const rects = els.every((e) => e.type === 'rect') ? (els as RectElement[]) : null;
  const kind = shapes ? shared(shapes, (e) => e.shape) : null;

  const fill = shared(els, (e) => fillKey(e.fill));
  const swatch = fill !== null && (SWATCHES as string[]).includes(fill) ? (fill as FillValue) : null;
  const pattern = fill !== null && PATTERNS.some((p) => p.value === fill) ? fill : fill === 'custom' ? 'custom' : '';
  const stroke = shared(els, (e) => e.stroke ?? defaults?.stroke ?? 2);
  const style = shared(els, (e) => strokeStyleKey(e.strokeStyle ?? defaults?.strokeStyle));
  const title = shapes && kind ? SHAPE_LABELS[kind] : rects ? 'Rectangle' : els.every((e) => e.type === 'ellipse') ? 'Ellipse' : 'Shapes';

  return (
    <InspectorSection title={title}>
      {shapes && (
        <Row testId="inspector-shape-kind" label="Shape">
          <Select
            aria-label="Shape"
            value={kind ?? ''}
            options={[...(kind === null ? [{ value: '', label: 'Mixed' }] : []), ...ShapeKind.options.map((k) => ({ value: k, label: SHAPE_LABELS[k] }))]}
            onChange={(e) => e.target.value && patch({ shape: e.target.value }, 'shape', 'Shape')}
          />
        </Row>
      )}
      <Row testId="inspector-shape-fill" label="Fill" fit>
        <SwatchPicker aria-label="Fill" value={swatch} onChange={(f) => patch({ fill: f === 'none' ? undefined : f }, 'fill', 'Fill')} options={SWATCHES} />
      </Row>
      <Row testId="inspector-shape-pattern" label="Pattern">
        <Select
          aria-label="Fill pattern"
          value={pattern}
          options={[
            { value: '', label: swatch ? 'None (swatch)' : 'None' },
            ...PATTERNS,
            ...(pattern === 'custom' ? [{ value: 'custom', label: 'Custom pattern' }] : []),
          ]}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'custom') return;
            patch({ fill: v === '' ? undefined : v }, 'fill', 'Fill');
          }}
        />
      </Row>
      <Row testId="inspector-shape-stroke" label="Stroke">
        <MmField label="Stroke width" prefix="W" dots={stroke} min={0} step={0.125} onDots={(v) => patch({ stroke: v }, 'stroke', 'Stroke width')} />
      </Row>
      <Row testId="inspector-shape-style" label="Line style" fit>
        <LineStylePicker
          value={style !== null && LINE_STYLES.includes(style) ? (style as LineStyle) : null}
          onChange={(v) => patch({ strokeStyle: v === 'solid' ? undefined : v }, 'strokeStyle', 'Line style')}
        />
      </Row>
      {(rects || shapes) && (
        <Row testId="inspector-shape-radius" label="Corners">
          <RadiusControl
            values={els.map((e) => (e.type === 'ellipse' ? undefined : e.radius))}
            allowPill={rects !== null}
            onChange={(r) => patch({ radius: r }, 'radius', 'Corner radius')}
          />
        </Row>
      )}
      {rects && <SidesRow rects={rects} onChange={(sides) => patch({ sides }, 'sides', 'Borders')} />}
      {shapes && kind && <ShapeKnobs kind={kind} shapes={shapes} patch={patch} />}
    </InspectorSection>
  );
}

function SidesRow({ rects, onChange }: { rects: RectElement[]; onChange: (sides: Side[] | undefined) => void }) {
  const all: Side[] = ['top', 'right', 'bottom', 'left'];
  const on = (side: Side) => rects.every((r) => (r.sides ?? all).includes(side));
  return (
    <Row testId="inspector-shape-sides" label="Borders">
      <div className={s.toggles}>
        {SIDES.map(({ side, label, icon }) => {
          const pressed = on(side);
          return (
            <IconButton
              key={side}
              size="sm"
              variant="secondary"
              label={label}
              pressed={pressed}
              icon={icon}
              onClick={() => {
                const next = all.filter((sd) => (sd === side ? !pressed : on(sd)));
                onChange(next.length === 4 ? undefined : next);
              }}
            />
          );
        })}
      </div>
    </Row>
  );
}

function ShapeKnobs({ kind, shapes, patch }: { kind: ShapeKind; shapes: ShapeElement[]; patch: (p: Record<string, unknown>, key: string, label?: string) => void }) {
  switch (kind) {
    case 'star':
    case 'polygon':
      return (
        <>
          <Row testId="inspector-shape-vertices" label={kind === 'star' ? 'Points' : 'Sides'}>
            <NumberField
              aria-label={kind === 'star' ? 'Number of points' : 'Number of sides'}
              value={shared(shapes, (e) => e.vertices ?? (kind === 'star' ? 5 : 6))}
              min={3}
              max={24}
              onChange={(v) => patch({ vertices: Math.round(v) }, 'vertices', 'Points')}
            />
          </Row>
          {kind === 'star' && (
            <Row testId="inspector-shape-inner" label="Inner size">
              <SliderField
                label="Inner radius"
                value={shared(shapes, (e) => e.innerRadius ?? 0.5)}
                fallback={0.5}
                min={0.05}
                max={0.95}
                step={0.05}
                scale={100}
                suffix="%"
                onChange={(v) => patch({ innerRadius: v }, 'innerRadius', 'Star inner radius')}
              />
            </Row>
          )}
        </>
      );
    case 'arrow':
    case 'chevron':
      return (
        <>
          <Row testId="inspector-shape-head" label={kind === 'arrow' ? 'Head' : 'Notch'}>
            <SliderField
              label={kind === 'arrow' ? 'Head length' : 'Notch depth'}
              value={shared(shapes, (e) => e.headRatio ?? 0.4)}
              fallback={0.4}
              min={0.05}
              max={0.95}
              step={0.05}
              scale={100}
              suffix="%"
              onChange={(v) => patch({ headRatio: v }, 'headRatio', kind === 'arrow' ? 'Arrow head' : 'Chevron notch')}
            />
          </Row>
          {kind === 'arrow' && (
            <Row testId="inspector-shape-shaft" label="Shaft">
              <SliderField
                label="Shaft thickness"
                value={shared(shapes, (e) => e.shaftRatio ?? 0.4)}
                fallback={0.4}
                min={0.05}
                max={1}
                step={0.05}
                scale={100}
                suffix="%"
                onChange={(v) => patch({ shaftRatio: v }, 'shaftRatio', 'Arrow shaft')}
              />
            </Row>
          )}
        </>
      );
    case 'checkbox':
      return (
        <Row testId="inspector-shape-checked" label="Ticked">
          <Switch aria-label="Draw the tick" checked={shapes.every((e) => e.checked === true)} onChange={(on) => patch({ checked: on || undefined }, 'checked', 'Tick')} label="Draw the tick" />
        </Row>
      );
    default:
      return null;
  }
}
