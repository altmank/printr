import { Pill } from 'lucide-react';
import type { Radius } from '@p1l/core';
import { IconButton } from '@/ui';
import { MmField } from '../controls';

/** Corner radius in mm with a "pill" toggle (half the short side). Per-corner radii read as mixed. */
export function RadiusControl({
  values,
  onChange,
  allowPill = true,
  disabled,
  label = 'Corner radius',
}: {
  values: readonly (Radius | undefined)[];
  onChange: (r: Radius | undefined) => void;
  allowPill?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const first = values[0];
  const same = values.every((v) => JSON.stringify(v) === JSON.stringify(first));
  const pill = same && first === 'pill';
  const dots = same && typeof (first ?? 0) === 'number' ? ((first as number | undefined) ?? 0) : null;
  return (
    <>
      <MmField label={label} prefix="R" dots={pill ? null : dots} min={0} step={0.5} onDots={(v) => onChange(v === 0 ? undefined : v)} disabled={disabled || pill} />
      {allowPill && (
        <span data-fixed>
          <IconButton size="sm" label={pill ? 'Square corners' : 'Pill (fully round ends)'} pressed={pill} icon={<Pill />} disabled={disabled} onClick={() => onChange(pill ? undefined : 'pill')} />
        </span>
      )}
    </>
  );
}
