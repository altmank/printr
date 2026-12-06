import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart, CaseLower, CaseSensitive, CaseUpper, Italic, Minus, Strikethrough, Underline,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { DEFAULT_FONT, FONT_WEIGHT_NAMES, fontInfo, listFonts, type FontWeight, type TextElement } from '@p1l/core';
import { IconButton, InspectorSection, NumberField, Segmented, Select, Switch } from '@/ui';
import { useEditor } from '../../model/context';
import { Caption, MmField, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import s from '../panels.module.css';
import { toMm } from '../units';
import { RadiusControl } from './RadiusControl';
import { TokenField } from './TokenField';
import { scaleOf, scalePatch, TYPE_SCALE, type ScaleKey } from './typeScale';
import { UnknownRefs } from './UnknownRefs';

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black',
};
const weightNum = (w: FontWeight | undefined, fallback: number): number => (w === undefined ? fallback : typeof w === 'number' ? w : FONT_WEIGHT_NAMES[w]);
const DEFAULT_SIZE = 32;
/** 1 mm = 72 / 25.4 pt. */
const PT_PER_MM = 72 / 25.4;

/** Size caption; `drawn` is the size the renderer really used (after shrink/grow/fill) when it differs. */
export function sizeCaption(size: number, drawn: number | undefined): string {
  const base = `${size} dots · about ${Math.round(toMm(size) * PT_PER_MM)} pt`;
  if (drawn === undefined || Math.abs(drawn - size) < 0.5) return base;
  return `${base} · drawn at ${Math.round(drawn)} dots (${Math.round(toMm(drawn) * PT_PER_MM)} pt)`;
}

/** Text: content with field tokens, font, type-scale presets, size (mm, 0.5 steps), weight, style, alignment, fit, spacing, case, invert. */
export function TextSection({ els }: { els: TextElement[] }) {
  const defaults = useEditor((st) => st.doc.defaults);
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);

  const font = shared(els, (e) => e.font ?? defaults?.font ?? DEFAULT_FONT);
  const info = fontInfo(font ?? DEFAULT_FONT);
  const size = shared(els, (e) => e.size ?? defaults?.size ?? DEFAULT_SIZE);
  const scale = scaleOf(els, defaults?.size ?? DEFAULT_SIZE);
  const weight = shared(els, (e) => weightNum(e.weight ?? defaults?.weight, 400));
  const flag = (k: 'italic' | 'underline' | 'strike') => els.every((e) => e[k] === true);
  const invert = els.every((e) => e.invert === true);
  const text = shared(els, (e) => e.text);
  const first = els.length === 1 ? els[0] : undefined;
  const drawn = useEditor((st) => (first ? st.render.text.get(first.id)?.size : undefined));
  const overflowing = useEditor((st) => els.some((e) => st.render.overflow.includes(e.id)));

  const fonts = listFonts();
  const fontOptions = [...(font === null ? [{ value: '', label: 'Mixed' }] : []), ...fonts.map((f) => ({ value: f.id, label: f.name }))];
  const weights = info?.weights ?? [400, 700];
  const weightOptions = [
    ...(weight === null ? [{ value: '', label: 'Mixed' }] : []),
    ...(weight !== null && !weights.includes(weight) ? [{ value: String(weight), label: `${WEIGHT_NAMES[weight] ?? weight} (not in font)` }] : []),
    ...weights.map((w) => ({ value: String(w), label: WEIGHT_NAMES[w] ?? String(w) })),
  ];

  const toggle = (k: 'italic' | 'underline' | 'strike', label: string, icon: ReactNode) => {
    const on = flag(k);
    return (
      <IconButton size="sm" variant="secondary" label={label} pressed={on} icon={icon} onClick={() => patch({ [k]: on ? undefined : true }, k)} data-testid={`inspector-text-${k}`} />
    );
  };

  return (
    <InspectorSection title={els.length > 1 ? `Text (${els.length})` : 'Text'}>
      <TokenField testId="inspector-text-content" label="Text" multiline placeholder="Type text, or insert a field" value={text} onChange={(t) => patch({ text: t }, 'text', 'Edit text')} />
      {text !== null && <UnknownRefs testId="inspector-text-refs" text={text} onText={(t) => patch({ text: t }, 'text', 'Edit text')} />}
      <Row testId="inspector-text-font" label="Font">
        <Select aria-label="Font" value={font ?? ''} options={fontOptions} onChange={(e) => e.target.value && patch({ font: e.target.value }, 'font', 'Font')} />
      </Row>
      <Row testId="inspector-text-scale" label="Scale" fit>
        <Segmented<ScaleKey>
          aria-label="Type scale"
          full
          value={scale}
          onChange={(k) => patch(scalePatch(k, els), 'size', 'Text size')}
          options={TYPE_SCALE.map((st) => ({ value: st.key, label: st.label, title: st.size ? `${st.label} · ${st.size} dots` : `${st.label} · fill the box` }))}
        />
      </Row>
      <Row testId="inspector-text-size" label="Size">
        <MmField label="Text size" dots={size} min={0.5} step={0.5} snapDots={4} onDots={(v) => patch({ size: v }, 'size', 'Text size')} />
      </Row>
      {size !== null && <Caption>{sizeCaption(size, drawn)}</Caption>}
      <Row testId="inspector-text-weight" label="Weight">
        <Select
          aria-label="Weight"
          value={weight === null ? '' : String(weight)}
          options={weightOptions}
          onChange={(e) => e.target.value && patch({ weight: Number(e.target.value) }, 'weight', 'Weight')}
        />
      </Row>
      <Row testId="inspector-text-style" label="Style">
        <div className={s.toggles}>
          {toggle('italic', 'Italic', <Italic />)}
          {toggle('underline', 'Underline', <Underline />)}
          {toggle('strike', 'Strikethrough', <Strikethrough />)}
        </div>
      </Row>
      <Row testId="inspector-text-align" label="Align">
        <Segmented
          aria-label="Horizontal alignment"
          full
          value={shared(els, (e) => e.align ?? 'left')}
          onChange={(v) => patch({ align: v === 'left' ? undefined : v }, 'align', 'Align text')}
          options={[
            { value: 'left', icon: <AlignLeft size={16} />, title: 'Left' },
            { value: 'center', icon: <AlignCenter size={16} />, title: 'Centre' },
            { value: 'right', icon: <AlignRight size={16} />, title: 'Right' },
            { value: 'justify', icon: <AlignJustify size={16} />, title: 'Justify' },
          ]}
        />
      </Row>
      <Row testId="inspector-text-valign" label="Vertical">
        <Segmented
          aria-label="Vertical alignment"
          full
          value={shared(els, (e) => e.valign ?? 'top')}
          onChange={(v) => patch({ valign: v === 'top' ? undefined : v }, 'valign', 'Align text')}
          options={[
            { value: 'top', icon: <AlignVerticalJustifyStart size={16} />, title: 'Top' },
            { value: 'middle', icon: <AlignVerticalJustifyCenter size={16} />, title: 'Middle' },
            { value: 'bottom', icon: <AlignVerticalJustifyEnd size={16} />, title: 'Bottom' },
          ]}
        />
      </Row>
      <Row testId="inspector-text-fit" label="Fit">
        <Segmented
          aria-label="Fit text to box"
          full
          value={shared(els, (e) => e.fit ?? 'none')}
          onChange={(v) => patch({ fit: v === 'none' ? undefined : v }, 'fit', 'Fit text')}
          options={[
            { value: 'none', label: 'Fixed' },
            { value: 'shrink', label: 'Shrink' },
            { value: 'grow', label: 'Grow' },
            { value: 'fill', label: 'Fill' },
          ]}
        />
      </Row>
      {overflowing && (
        <Caption tone="danger" testId="inspector-text-overflow">
          {els.length > 1 ? 'Some text is cut off.' : 'The text is cut off.'} Enlarge the box, use a smaller size, or set Fit to Shrink.
        </Caption>
      )}
      <Row testId="inspector-text-wrap" label="Wrap">
        <Switch
          aria-label="Wrap lines to the box width"
          checked={els.every((e) => e.wrap === true)}
          onChange={(on) => patch({ wrap: on || undefined }, 'wrap', 'Wrap text')}
          label="Wrap to box width"
        />
      </Row>
      <Row testId="inspector-text-spacing" label="Spacing">
        <NumberField
          aria-label="Line height"
          prefix="↕"
          suffix="×"
          value={shared(els, (e) => e.lineHeight ?? 1.15)}
          min={0.5}
          max={4}
          step={0.05}
          precision={2}
          onChange={(v) => patch({ lineHeight: v }, 'lineHeight', 'Line height')}
        />
        <MmField
          label="Letter spacing"
          prefix="↔"
          dots={shared(els, (e) => e.letterSpacing ?? 0)}
          step={0.125}
          min={-4}
          onDots={(v) => patch({ letterSpacing: v === 0 ? undefined : v }, 'letterSpacing', 'Letter spacing')}
        />
      </Row>
      <Row testId="inspector-text-case" label="Case">
        <Segmented
          aria-label="Letter case"
          full
          value={shared(els, (e) => e.transform ?? 'none')}
          onChange={(v) => patch({ transform: v === 'none' ? undefined : v }, 'transform', 'Letter case')}
          options={[
            { value: 'none', icon: <Minus size={16} />, title: 'As typed' },
            { value: 'upper', icon: <CaseUpper size={16} />, title: 'UPPERCASE' },
            { value: 'lower', icon: <CaseLower size={16} />, title: 'lowercase' },
            { value: 'title', icon: <CaseSensitive size={16} />, title: 'Title Case' },
          ]}
        />
      </Row>
      <Row testId="inspector-text-invert" label="Invert">
        <span data-fixed>
          <Switch aria-label="White text on a black box" checked={invert} onChange={(on) => patch({ invert: on || undefined }, 'invert', 'Invert text')} />
        </span>
        <RadiusControl values={els.map((e) => e.radius)} disabled={!invert} label="Box corner radius" onChange={(r) => patch({ radius: r }, 'radius', 'Corner radius')} />
      </Row>
    </InspectorSection>
  );
}
