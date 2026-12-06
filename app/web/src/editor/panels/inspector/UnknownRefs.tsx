import { useMemo } from 'react';
import { Button } from '@/ui';
import { addField } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import { renameRefs, suggestField, unknownRefs } from '../../model/fieldRefs';
import { collectIds } from '../../model/tree';
import { Caption } from '../controls';
import { FIELD_ID_RE } from '../fieldIds';
import s from '../panels.module.css';

/** "Title Case" label for a new field made from an id (`tagNumber` → "Tag number"). */
const labelFromId = (id: string): string => {
  const words = id.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * Warns about `{name}` placeholders in `text` that match no field, with one fix each: use the likely field
 * (rewrites the text through `onText`) or add a text field with that id.
 */
export function UnknownRefs({ text, onText, testId }: { text: string; onText: (next: string) => void; testId: string }) {
  const store = useEditorStore();
  const fields = useEditor((st) => st.doc.fields);
  const doc = useEditor((st) => st.doc);
  const fieldIds = useMemo(() => new Set((fields ?? []).map((f) => f.id)), [fields]);
  const unknown = unknownRefs(text, fieldIds);
  if (unknown.length === 0) return null;
  const taken = new Set([...collectIds(doc), ...fieldIds]);
  return (
    <div className={s.refs} data-testid={testId}>
      {unknown.map((name) => {
        const like = suggestField(name, fieldIds);
        const canAdd = FIELD_ID_RE.test(name) && !taken.has(name);
        return (
          <div key={name} className={s.refRow}>
            <Caption tone="danger">{`{${name}} is not a field, so it prints as typed.`}</Caption>
            <div className={s.refActions}>
              {like && (
                <Button size="sm" variant="secondary" title={`Use {${like}}`} onClick={() => onText(renameRefs(text, name, like))} data-testid={`${testId}-use-${like}`}>
                  <span className={s.refLabel}>{`Use {${like}}`}</span>
                </Button>
              )}
              {canAdd && (
                <Button
                  size="sm"
                  variant="ghost"
                  title={`Add field “${name}”`}
                  onClick={() => addField(store, 'text', { id: name, label: labelFromId(name) })}
                  data-testid={`${testId}-add-${name}`}
                >
                  <span className={s.refLabel}>{`Add field “${name}”`}</span>
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
