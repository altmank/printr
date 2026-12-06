import { useEffect, useState, type ComponentProps } from 'react';
import { TextArea, TextField } from '@/ui';

type Common = { value: string; onCommit: (v: string) => void; multiline?: boolean };
type Props = Common & Omit<ComponentProps<typeof TextField>, 'value' | 'onChange' | 'defaultValue'>;

/**
 * A text input that keeps a local draft and commits on blur or Enter (Escape reverts). Used where the model call has
 * no coalescing (field definitions), so typing a label is one undo step, not one per key.
 */
export function CommitText({ value, onCommit, multiline, onBlur, onKeyDown, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft === value) return;
    onCommit(draft);
    // If the model rejected or ignored the value, show the stored one again (a real change re-syncs via the effect).
    setDraft(value);
  };
  if (multiline) {
    return (
      <TextArea
        {...(rest as ComponentProps<typeof TextArea>)}
        rows={2}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(value);
        }}
      />
    );
  }
  return (
    <TextField
      {...rest}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        commit();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') setDraft(value);
        onKeyDown?.(e);
      }}
    />
  );
}
