import { Search } from 'lucide-react';
import { Dialog as R, VisuallyHidden } from 'radix-ui';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { cx } from '@/ui';
import { useEditor } from '../model/context';
import { ACTIONS, isEnabled, labelOf, runAction, type ActionEnv } from './actions';
import { fuzzyFilter } from './fuzzy';
import { Shortcut } from './Shortcut';
import s from './shell.module.css';

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  env: ActionEnv;
}

/** ⌘K: fuzzy search over every available action and insert kind. ↑/↓ to move, ↵ to run, Esc to close. */
export function CommandPalette({ open, onOpenChange, env }: CommandPaletteProps) {
  return (
    <R.Root open={open} onOpenChange={onOpenChange}>
      <R.Portal>
        <R.Overlay className={s.paletteScrim} />
        <R.Content className={s.palette} data-testid="palette" aria-describedby={undefined}>
          <VisuallyHidden.Root asChild>
            <R.Title>Command palette</R.Title>
          </VisuallyHidden.Root>
          {open && <PaletteBody env={env} close={() => onOpenChange(false)} />}
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}

function PaletteBody({ env, close }: { env: ActionEnv; close: () => void }) {
  const state = useEditor((st) => st);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();

  const available = useMemo(() => ACTIONS.filter((a) => !a.paletteHidden && isEnabled(a, state)), [state]);
  const results = useMemo(
    () => fuzzyFilter(available, query, (a) => [labelOf(a, state), `${a.group} ${a.keywords ?? ''}`]),
    [available, query, state],
  );
  const current = Math.min(active, Math.max(results.length - 1, 0));

  const run = (i: number) => {
    const a = results[i];
    if (!a) return;
    close();
    runAction(a, env);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = results.length;
      if (n) setActive((current + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(current);
    }
  };

  const optionId = (i: number) => `${listId}-${i}`;

  return (
    <>
      <div className={s.paletteSearch}>
        <Search aria-hidden />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={results.length ? optionId(current) : undefined}
          aria-label="Search actions"
          placeholder="Type a command or search…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div id={listId} role="listbox" aria-label="Actions" className={s.paletteList}>
        {results.length === 0 && <p className={s.paletteEmpty}>No matching commands</p>}
        {results.map((a, i) => {
          const Icon = a.icon;
          return (
            <div
              key={a.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              className={cx(s.paletteItem, i === current && s.paletteItemActive)}
              onPointerMove={() => i !== current && setActive(i)}
              onClick={() => run(i)}
            >
              {Icon && <Icon aria-hidden />}
              <span className={s.paletteLabel}>{labelOf(a, state)}</span>
              <span className={s.paletteGroup}>{a.group}</span>
              {a.shortcut?.[0] && <Shortcut combo={a.shortcut[0]} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
