import { BatteryFull, BatteryLow, BatteryMedium, BatteryWarning } from 'lucide-react';
import { cx } from '@/ui';
import s from './ui-BatteryGlyph.module.css';
import { isBatteryLow } from './ui-printerText';

/** Battery icon (warning colour below 20 %), with the percentage unless `compact`. */
export function BatteryGlyph({ level, compact }: { level: number; compact?: boolean }) {
  const pct = Math.round(Math.min(100, Math.max(0, level)));
  const low = isBatteryLow(pct);
  const Icon = low ? BatteryWarning : pct < 50 ? BatteryLow : pct < 80 ? BatteryMedium : BatteryFull;
  return (
    <span className={cx(s.battery, low && s.low)} aria-label={`Battery ${pct} percent${low ? ', low' : ''}`} role="img">
      <Icon aria-hidden />
      {!compact && <span className={s.pct}>{pct}%</span>}
    </span>
  );
}
