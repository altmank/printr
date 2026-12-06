import { Dialog } from '@/ui';
import { ACTIONS, EXTRA_SHORTCUTS, type ActionGroup } from './actions';
import { Shortcut } from './Shortcut';
import s from './shell.module.css';

const GROUPS: readonly ActionGroup[] = ['Edit', 'Arrange', 'Tools', 'View', 'Help'];

interface Row {
  label: string;
  keys: readonly string[];
  hold?: string;
}

/** `?`: every shortcut, grouped. */
export function CheatSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const rows = (g: ActionGroup): Row[] => [
    ...ACTIONS.filter((a) => a.group === g && a.shortcut?.length).map((a) => ({
      label: a.name ?? (typeof a.label === 'string' ? a.label : a.id),
      keys: (a.shortcut ?? []).slice(0, 2),
    })),
    ...EXTRA_SHORTCUTS.filter((x) => x.group === g),
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts" width={720}>
      <div className={s.cheat} data-testid="cheatsheet">
        {GROUPS.map((g) => (
          <section key={g} className={s.cheatGroup} aria-label={g}>
            <h3 className={s.cheatHead}>{g}</h3>
            <dl>
              {rows(g).map((r) => (
                <div key={r.label} className={s.cheatRow}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.hold && (
                      <span className={s.cheatAlt}>
                        <Shortcut combo={r.hold} />
                        <span className={s.cheatOr}>+</span>
                      </span>
                    )}
                    {r.keys.map((k, i) => (
                      <span key={k} className={s.cheatAlt}>
                        {i > 0 && r.keys.length === 2 && <span className={s.cheatOr}>or</span>}
                        <Shortcut combo={k} />
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
