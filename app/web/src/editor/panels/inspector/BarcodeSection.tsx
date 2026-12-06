import { useMemo } from 'react';
import { BarcodeFormat, type BarcodeElement } from '@p1l/core';
import { InspectorSection, Select, Switch } from '@/ui';
import { Caption, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import { TokenField } from './TokenField';
import { UnknownRefs } from './UnknownRefs';

const FORMATS: Record<BarcodeFormat, { label: string; help: string }> = {
  code128: { label: 'Code 128', help: 'Any text. The usual choice.' },
  ean13: { label: 'EAN-13', help: '12 digits (the check digit is added) or 13.' },
  upca: { label: 'UPC-A', help: '11 digits (the check digit is added) or 12.' },
  code39: { label: 'Code 39', help: 'Capitals, digits and - . $ / + % space.' },
  datamatrix: { label: 'Data Matrix', help: 'Square 2D code; any text, very compact.' },
};

/** Barcodes: format, data with field chips, human-readable text. */
export function BarcodeSection({ els }: { els: BarcodeElement[] }) {
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const format = shared(els, (e) => e.format);
  const data = shared(els, (e) => e.data);
  return (
    <InspectorSection title={els.length > 1 ? `Barcodes (${els.length})` : 'Barcode'}>
      <Row testId="inspector-barcode-format" label="Format">
        <Select
          aria-label="Barcode format"
          value={format ?? ''}
          options={[...(format === null ? [{ value: '', label: 'Mixed' }] : []), ...BarcodeFormat.options.map((f) => ({ value: f, label: FORMATS[f].label }))]}
          onChange={(e) => e.target.value && patch({ format: e.target.value }, 'format', 'Barcode format')}
        />
      </Row>
      {format && <Caption>{FORMATS[format].help}</Caption>}
      <TokenField testId="inspector-barcode-data" label="Barcode data" chips placeholder="HW-014" value={data} onChange={(t) => patch({ data: t }, 'data', 'Barcode data')} />
      {data !== null && <UnknownRefs testId="inspector-barcode-refs" text={data} onText={(t) => patch({ data: t }, 'data', 'Barcode data')} />}
      <Row testId="inspector-barcode-text" label="Text">
        <Switch
          aria-label="Show the text under the bars"
          checked={els.every((e) => e.showText === true)}
          onChange={(on) => patch({ showText: on || undefined }, 'showText', 'Barcode text')}
          label="Show under the bars"
        />
      </Row>
    </InspectorSection>
  );
}
