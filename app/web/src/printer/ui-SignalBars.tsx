import { cx } from '@/ui';
import s from './ui-SignalBars.module.css';
import { SIGNAL_WORDS, signalLevel } from './ui-printerText';

/** Four bars from a BLE rssi (dBm). */
export function SignalBars({ rssi }: { rssi: number }) {
  const level = signalLevel(rssi);
  const words = `Signal ${SIGNAL_WORDS[level].toLowerCase()}`;
  return (
    <span className={s.bars} role="img" aria-label={words} title={`${words} (${rssi} dBm)`}>
      {[1, 2, 3, 4].map((n) => (
        <span key={n} className={cx(s.bar, n <= level && s.on, level === 1 && n === 1 && s.weak)} />
      ))}
    </span>
  );
}
