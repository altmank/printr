import { useState } from 'react';
import { cx } from '@/ui';
import { useEditor, useEditorStore } from '../model/context';
import s from './shell.module.css';

/** The label's name, edited in place. Enter or blur commits (one undo step), Esc reverts. */
export function DocName({ className }: { className?: string }) {
  const store = useEditorStore();
  const name = useEditor((st) => st.doc.name);
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    const next = draft?.trim();
    setDraft(null);
    if (next && next !== name) store.transact('Rename label', (d) => void (d.name = next));
  };

  return (
    <input
      className={cx(s.docName, className)}
      data-testid="topbar-name"
      aria-label="Label name"
      value={draft ?? name}
      size={Math.max(8, Math.min(40, (draft ?? name).length + 1))}
      spellCheck={false}
      enterKeyHint="done"
      onFocus={(e) => {
        setDraft(name);
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          const el = e.currentTarget;
          setDraft(name);
          // Revert, then leave the field once the reverted value is rendered.
          requestAnimationFrame(() => el.blur());
        }
      }}
    />
  );
}
