import { AlertCircle, Check, LoaderCircle } from 'lucide-react';
import type { SaveState } from './model/autosave';
import s from './SaveIndicator.module.css';

const TEXT: Record<SaveState, string> = { saved: 'Saved', unsaved: 'Editing', saving: 'Saving…', error: 'Not saved' };

/** Small autosave status for the designer top bar. */
export function SaveIndicator({ state }: { state: SaveState }) {
  const icon = state === 'error' ? <AlertCircle /> : state === 'saved' ? <Check /> : <LoaderCircle className={s.spin} />;
  return (
    <span className={s.root} data-state={state} role="status" aria-live="polite" data-testid="save-indicator">
      {state !== 'unsaved' && icon}
      {TEXT[state]}
    </span>
  );
}
