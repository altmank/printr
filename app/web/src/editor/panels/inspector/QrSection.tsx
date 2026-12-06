import { useMemo } from 'react';
import type { QrElement } from '@p1l/core';
import { InspectorSection, NumberField, Segmented, Select, Switch } from '@/ui';
import { useEditor } from '../../model/context';
import { boxOf } from '../../model/geometry';
import { Caption, Row } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import { toMm } from '../units';
import { autoModuleCeiling, MIN_MODULE_DOTS, smallestQrDots } from './qrModule';
import { TokenField } from './TokenField';
import { UnknownRefs } from './UnknownRefs';

const ECC_HELP = { L: 'Low: 7 % can be damaged', M: 'Medium: 15 %', Q: 'Quartile: 25 %', H: 'High: 30 %, survives scuffs' } as const;

/** Module sizes offered besides "auto" (dots per module); a document's other value is listed too. */
const MODULE_SIZES = [3, 4, 5, 6, 8, 10] as const;

const fmtMm = (dots: number): string => `${toMm(dots).toFixed(2).replace(/\.?0+$/, '')} mm`;

/** Module size (auto or whole dots) with what it means for this box: dots per module, and the house-minimum warning. */
function ModuleRows({ els, patch }: { els: QrElement[]; patch: ReturnType<typeof usePatch> }) {
  const doc = useEditor((st) => st.doc);
  const module = shared(els, (e) => e.module ?? 0);
  const one = els.length === 1 ? els[0] : undefined;
  const box = one ? boxOf(doc, one.id) : undefined;
  const qz = one?.quietZone ?? 1;
  const sizes: readonly number[] = module !== null && module > 0 && !(MODULE_SIZES as readonly number[]).includes(module)
    ? [...MODULE_SIZES, module].sort((a, b) => a - b)
    : MODULE_SIZES;
  const options = [
    ...(module === null ? [{ value: '', label: 'Mixed' }] : []),
    { value: '0', label: 'Auto (largest that fits)' },
    ...sizes.map((m) => ({ value: String(m), label: `${m} dots per module` })),
  ];
  let caption: string | null = null;
  let warn = false;
  if (module !== null && module > 0) {
    const side = smallestQrDots(module, qz);
    const thin = module < MIN_MODULE_DOTS;
    const clipped = box !== undefined && side > Math.min(box.w, box.h);
    warn = thin || clipped;
    caption = thin
      ? `${module} dots per module is under the ${MIN_MODULE_DOTS}-dot minimum; it may not scan.`
      : clipped
        ? `Even the smallest QR needs ${fmtMm(side)} at ${module} dots per module, so it is clipped. Enlarge the box or pick Auto.`
        : `${module} dots per module (${fmtMm(module)}).`;
  } else if (module === 0 && box) {
    const ceiling = autoModuleCeiling(box.w, box.h, qz);
    warn = ceiling < MIN_MODULE_DOTS;
    caption = warn
      ? `At most ${ceiling} dots per module here, under the ${MIN_MODULE_DOTS}-dot minimum. Make it at least ${fmtMm(smallestQrDots(MIN_MODULE_DOTS, qz))} square.`
      : `At most ${ceiling} dots per module here; longer data gets smaller modules.`;
  }
  return (
    <>
      <Row testId="inspector-qr-module" label="Module">
        <Select
          aria-label="Module size"
          value={module === null ? '' : String(module)}
          options={options}
          onChange={(e) => {
            if (e.target.value === '') return;
            const m = Number(e.target.value);
            patch({ module: m > 0 ? m : undefined }, 'module', 'QR module size');
          }}
        />
      </Row>
      {caption && <Caption {...(warn ? { tone: 'danger' as const } : {})} testId="inspector-qr-module-note">{caption}</Caption>}
    </>
  );
}

/** QR codes: data with field chips, error correction, module size, quiet zone, invert. */
export function QrSection({ els }: { els: QrElement[] }) {
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const ecc = shared(els, (e) => e.ecc ?? 'M');
  const data = shared(els, (e) => e.data);
  return (
    <InspectorSection title={els.length > 1 ? `QR codes (${els.length})` : 'QR code'}>
      <TokenField
        testId="inspector-qr-data"
        label="QR data"
        chips
        placeholder="https://example.com/{tag}"
        value={data}
        onChange={(t) => patch({ data: t }, 'data', 'QR data')}
      />
      {data !== null && <UnknownRefs testId="inspector-qr-refs" text={data} onText={(t) => patch({ data: t }, 'data', 'QR data')} />}
      <Row testId="inspector-qr-ecc" label="Recovery">
        <Segmented
          aria-label="Error correction"
          full
          value={ecc}
          onChange={(v) => patch({ ecc: v === 'M' ? undefined : v }, 'ecc', 'Error correction')}
          options={(['L', 'M', 'Q', 'H'] as const).map((v) => ({ value: v, label: v }))}
        />
      </Row>
      {ecc && <Caption>{ECC_HELP[ecc]}</Caption>}
      <ModuleRows els={els} patch={patch} />
      <Row testId="inspector-qr-quiet" label="Quiet zone">
        <NumberField
          aria-label="Quiet zone in modules"
          suffix="modules"
          value={shared(els, (e) => e.quietZone ?? 1)}
          min={0}
          max={4}
          onChange={(v) => patch({ quietZone: Math.round(v) === 1 ? undefined : Math.round(v) }, 'quietZone', 'Quiet zone')}
        />
      </Row>
      <Row testId="inspector-qr-invert" label="Invert">
        <Switch aria-label="Invert QR code" checked={els.every((e) => e.invert === true)} onChange={(on) => patch({ invert: on || undefined }, 'invert', 'Invert QR')} label="White on black" />
      </Row>
    </InspectorSection>
  );
}
