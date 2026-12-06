import { Kbd } from '@/ui';
import { comboParts, formatCombo, isMacLike } from './keymap';
import s from './shell.module.css';

const MAC = isMacLike();

/** A combo as Kbd caps: ⇧ ⌘ Z on Mac, Ctrl Shift Z elsewhere. */
export function Shortcut({ combo }: { combo: string }) {
  return (
    <span className={s.combo} aria-label={formatCombo(combo, MAC)}>
      {comboParts(combo, MAC).map((p, i) => (
        <Kbd key={i}>{p}</Kbd>
      ))}
    </span>
  );
}

/** Tooltip/menu text for a combo, in the platform's convention. */
export const shortcutText = (combo: string | undefined): string | undefined => (combo ? formatCombo(combo, MAC) : undefined);
