import { Printer } from 'lucide-react';
import { useState } from 'react';
import { cx, Tooltip, useIsPhone } from '@/ui';
import { ConnectSheet } from './ConnectSheet';
import s from './PrinterChip.module.css';
import { usePrinter } from './store';
import type { PrinterSnapshot } from './types';
import { BatteryGlyph } from './ui-BatteryGlyph';
import { chipAriaLabel, chipLabel, chipState, chipTooltip, dotTone } from './ui-printerText';
import { StatusDot } from './ui-StatusDot';
import { useNow } from './ui-useNow';

export interface PrinterChipViewProps {
  /** `releaseAt` is optional so fixtures without the idle countdown still render. */
  snapshot: Pick<PrinterSnapshot, 'state' | 'device' | 'battery' | 'lastError' | 'job'> & Partial<Pick<PrinterSnapshot, 'releaseAt'>>;
  onClick?: () => void;
  /** Printer icon with the status dot as a corner badge, + battery (44 px target). Default: on phones. */
  compact?: boolean;
}

/** Pure chip: renders a printer snapshot (see `chipState` for the steady 'ready' look). Tooltip when not compact. */
export function PrinterChipView({ snapshot, onClick, compact }: PrinterChipViewProps) {
  const phone = useIsPhone();
  const small = compact ?? phone;
  const tone = dotTone(chipState(snapshot), snapshot.lastError != null);
  // Idle countdown ("P1L-3A1F · 4 min"): one 30 s tick, only while connected with a release time.
  const now = useNow(snapshot.state === 'connected' ? (snapshot.releaseAt ?? null) : null);
  const label = chipAriaLabel(snapshot, now);

  const chip = (
    <button
      type="button"
      className={cx(s.chip, small && s.compact, tone === 'danger' && s.danger)}
      aria-label={label}
      title={small ? label : undefined}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {small ? (
        <span className={s.glyph}>
          <Printer aria-hidden />
          <span className={s.badge}>
            <StatusDot tone={tone} />
          </span>
        </span>
      ) : (
        <>
          <StatusDot tone={tone} />
          <span className={s.label}>{chipLabel(snapshot, now)}</span>
        </>
      )}
      {snapshot.battery != null && <BatteryGlyph level={snapshot.battery} compact={small} />}
    </button>
  );
  if (small) return chip;

  return <Tooltip content={chipTooltip(snapshot, now)}>{chip}</Tooltip>;
}

/** Top-bar printer status. Click opens the ConnectSheet. */
export interface PrinterChipProps {
  /** Force the compact (icon) or full chip; default: compact on phones. */
  compact?: boolean;
}

export function PrinterChip({ compact }: PrinterChipProps = {}) {
  const printer = usePrinter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PrinterChipView snapshot={printer} onClick={() => setOpen(true)} {...(compact != null ? { compact } : {})} />
      <ConnectSheet open={open} onOpenChange={setOpen} />
    </>
  );
}
