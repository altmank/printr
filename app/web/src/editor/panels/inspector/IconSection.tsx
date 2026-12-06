import { Replace } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { IconElement } from '@p1l/core';
import { IconPicker } from '@/pickers';
import { Button, InspectorSection, NumberField, Segmented, Switch } from '@/ui';
import { MmField, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import { insetNumber } from '../units';
import { RadiusControl } from './RadiusControl';

/** Icons: replace, ink colour or inverted box, stroke width, padding. */
export function IconSection({ els }: { els: IconElement[] }) {
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const [picking, setPicking] = useState(false);
  const icon = shared(els, (e) => e.icon);
  const invert = els.every((e) => e.invert === true);
  const stroky = els.every((e) => /^(lucide|tabler):/.test(e.icon));

  return (
    <InspectorSection title={els.length > 1 ? `Icons (${els.length})` : 'Icon'}>
      <Button block icon={<Replace />} onClick={() => setPicking(true)} data-testid="inspector-icon-replace">
        {icon ? `Replace ${icon.split(':')[1] ?? icon}…` : 'Replace icons…'}
      </Button>
      <Row testId="inspector-icon-color" label="Ink">
        <Segmented
          aria-label="Icon colour"
          full
          value={shared(els, (e) => e.color ?? 'black')}
          onChange={(v) => patch({ color: v === 'black' ? undefined : v }, 'color', 'Icon colour')}
          options={[
            { value: 'black', label: 'Black' },
            { value: 'white', label: 'White' },
          ]}
        />
      </Row>
      <Row testId="inspector-icon-invert" label="Invert">
        <span data-fixed>
          <Switch aria-label="White icon on a black box" checked={invert} onChange={(on) => patch({ invert: on || undefined }, 'invert', 'Invert icon')} />
        </span>
        <RadiusControl values={els.map((e) => e.radius)} disabled={!invert} label="Box corner radius" onChange={(r) => patch({ radius: r }, 'radius', 'Corner radius')} />
      </Row>
      {stroky && (
        <Row testId="inspector-icon-stroke" label="Stroke">
          <NumberField
            aria-label="Icon stroke width"
            value={shared(els, (e) => e.strokeWidth ?? 2)}
            min={0.5}
            max={4}
            step={0.25}
            precision={2}
            onChange={(v) => patch({ strokeWidth: v === 2 ? undefined : v }, 'strokeWidth', 'Icon stroke')}
          />
        </Row>
      )}
      <Row testId="inspector-icon-padding" label="Padding">
        <MmField
          label="Icon padding"
          dots={shared(els, (e) => insetNumber(e.padding))}
          min={0}
          step={0.5}
          onDots={(v) => patch({ padding: v === 0 ? undefined : v }, 'padding', 'Icon padding')}
        />
      </Row>
      <IconPicker open={picking} onOpenChange={setPicking} {...(icon ? { current: icon } : {})} onPick={(id) => patch({ icon: id }, 'icon', 'Replace icon')} />
    </InspectorSection>
  );
}
