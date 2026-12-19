import { Braces, Plus } from 'lucide-react';
import { useRef } from 'react';
import { Button, Menu, TextArea, TextField, type MenuEntry } from '@/ui';
import { addField } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import s from '../panels.module.css';
import { insertField, token } from '../tokens';

export interface TokenFieldProps {
  /** null = mixed. */
  value: string | null;
  onChange: (text: string) => void;
  label: string;
  testId: string;
  placeholder?: string;
  multiline?: boolean;
  /** Show the fields as one-tap chips under the input (QR, barcode). The "Insert field" menu is always there. */
  chips?: boolean;
}

/** Text with `{field}` placeholders: inserts a field token at the cursor (menu or chips), a bare id inside `{=…}`. */
export function TokenField({ value, onChange, label, testId, placeholder, multiline, chips }: TokenFieldProps) {
  const store = useEditorStore();
  const fields = useEditor((st) => st.doc.fields);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  const insert = (fieldId: string) => {
    const el = ref.current;
    const text = value ?? '';
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = insertField(text, start, end, fieldId);
    onChange(next.text);
    store.endBurst();
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  const items: MenuEntry[] = [
    ...(fields?.length ? [{ heading: 'Insert field' }] : []),
    ...(fields ?? []).map((f) => ({ label: f.label || f.id, shortcut: token(f.id), onSelect: () => insert(f.id) })),
    ...(fields?.length ? (['separator'] as const) : []),
    { label: 'New text field', icon: <Plus size={16} aria-hidden />, onSelect: () => insert(addField(store, 'text')) },
  ];

  const common = {
    'aria-label': label,
    value: value ?? '',
    placeholder: value === null ? 'Mixed' : placeholder,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onBlur: () => store.endBurst(),
  };

  return (
    <div className={s.tokenBox} data-testid={testId}>
      {multiline ? <TextArea ref={ref} rows={3} {...common} /> : <TextField ref={ref} {...common} />}
      <div className={s.chips}>
        {chips &&
          (fields ?? []).map((f) => (
            <button key={f.id} type="button" className={s.chip} title={`Insert ${f.label || f.id}`} onClick={() => insert(f.id)}>
              <Braces aria-hidden />
              {f.id}
            </button>
          ))}
        <Menu
          align="start"
          items={items}
          trigger={
            <Button size="sm" variant="ghost" icon={<Braces />} data-testid={`${testId}-insert-field`}>
              Insert field
            </Button>
          }
        />
      </div>
    </div>
  );
}
