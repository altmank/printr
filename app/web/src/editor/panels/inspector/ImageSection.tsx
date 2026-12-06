import { ImagePlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Dither, type ImageElement } from '@p1l/core';
import { ImageImport } from '@/pickers';
import { Button, InspectorSection, Segmented, Select, Switch } from '@/ui';
import { useEditor } from '../../model/context';
import { boxOf } from '../../model/geometry';
import { Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import { SliderField } from './SliderField';

const DITHER_LABELS: Record<Dither, string> = {
  threshold: 'Threshold (line art)',
  'floyd-steinberg': 'Floyd–Steinberg (photos)',
  atkinson: 'Atkinson (crisp photos)',
  ordered: 'Ordered (pattern)',
};

/** Images: fit, dithering and tone, invert, replace. */
export function ImageSection({ els }: { els: ImageElement[] }) {
  const doc = useEditor((st) => st.doc);
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const [replacing, setReplacing] = useState(false);
  const one = els.length === 1 ? els[0] : undefined;
  const box = useMemo(() => (one ? boxOf(doc, one.id) : undefined), [doc, one]);
  const dither = shared(els, (e) => e.dither ?? 'floyd-steinberg');
  const invert = els.every((e) => e.invert === true);

  return (
    <InspectorSection title={els.length > 1 ? `Images (${els.length})` : 'Image'}>
      {one && (
        <Button block icon={<ImagePlus />} onClick={() => setReplacing(true)} data-testid="inspector-image-replace">
          Replace image…
        </Button>
      )}
      <Row testId="inspector-image-fit" label="Fit">
        <Segmented
          aria-label="Image fit"
          full
          value={shared(els, (e) => e.fit ?? 'contain')}
          onChange={(v) => patch({ fit: v === 'contain' ? undefined : v }, 'fit', 'Image fit')}
          options={[
            { value: 'contain', label: 'Fit' },
            { value: 'cover', label: 'Fill' },
            { value: 'stretch', label: 'Stretch' },
          ]}
        />
      </Row>
      <Row testId="inspector-image-dither" label="Dither">
        <Select
          aria-label="Dithering"
          value={dither ?? ''}
          options={[...(dither === null ? [{ value: '', label: 'Mixed' }] : []), ...Dither.options.map((d) => ({ value: d, label: DITHER_LABELS[d] }))]}
          onChange={(e) => e.target.value && patch({ dither: e.target.value }, 'dither', 'Dithering')}
        />
      </Row>
      <Row testId="inspector-image-threshold" label="Threshold">
        <SliderField label="Threshold" value={shared(els, (e) => e.threshold ?? 128)} fallback={128} min={0} max={255} onChange={(v) => patch({ threshold: v }, 'threshold', 'Threshold')} />
      </Row>
      <Row testId="inspector-image-brightness" label="Brightness">
        <SliderField label="Brightness" value={shared(els, (e) => e.brightness ?? 0)} fallback={0} min={-100} max={100} onChange={(v) => patch({ brightness: v === 0 ? undefined : v }, 'brightness', 'Brightness')} />
      </Row>
      <Row testId="inspector-image-contrast" label="Contrast">
        <SliderField label="Contrast" value={shared(els, (e) => e.contrast ?? 0)} fallback={0} min={-100} max={100} onChange={(v) => patch({ contrast: v === 0 ? undefined : v }, 'contrast', 'Contrast')} />
      </Row>
      <Row testId="inspector-image-invert" label="Invert">
        <Switch aria-label="Invert image" checked={invert} onChange={(on) => patch({ invert: on || undefined }, 'invert', 'Invert image')} label="Swap black and white" />
      </Row>
      {one && (
        <ImageImport
          open={replacing}
          onOpenChange={setReplacing}
          {...(box ? { target: { widthDots: Math.max(1, Math.round(box.w)), heightDots: Math.max(1, Math.round(box.h)) } } : {})}
          onDone={(r) => patch({ ...r.patch }, 'replace', 'Replace image')}
        />
      )}
    </InspectorSection>
  );
}
