import {
  ArrowDown, ArrowUp, Braces, Calendar, Hash, ListOrdered, List, MoreHorizontal, Plus, TextCursorInput, ToggleLeft, Trash2,
  Type, AlignLeft, X,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { ChoiceOption, Field, FieldType } from '@p1l/core';
import { Button, EmptyState, IconButton, Menu, NumberField, Select, Switch, TextField, toast, type MenuEntry } from '@/ui';
import { addField, insertElement, moveField, removeField, renameField, update, updateField } from '../../model/commands';
import { useEditor, useEditorStore } from '../../model/context';
import type { EditorStore } from '../../model/store';
import { collectIds, findElement } from '../../model/tree';
import { CommitText } from '../CommitText';
import { Row } from '../controls';
import { FIELD_TYPE_LABELS, autoIdFor, fieldIdError, optionLabel, optionValue, retypePatch } from '../fieldIds';
import s from './fields.module.css';
import ps from '../panels.module.css';
import { appendToken, token } from '../tokens';

const TYPE_ICONS: Record<FieldType, ReactNode> = {
  text: <Type aria-hidden />,
  multiline: <AlignLeft aria-hidden />,
  number: <Hash aria-hidden />,
  date: <Calendar aria-hidden />,
  choice: <List aria-hidden />,
  counter: <ListOrdered aria-hidden />,
  boolean: <ToggleLeft aria-hidden />,
};
const TYPES = Object.keys(FIELD_TYPE_LABELS) as FieldType[];

/**
 * Put `{fieldId}` into the selected text (or QR/barcode data). With nothing suitable selected, a new text element
 * holding the token is added at the label centre.
 */
export function insertFieldIntoText(store: EditorStore, fieldId: string): void {
  const { doc, selection } = store.getState();
  const target = selection.map((id) => findElement(doc, id)).find((e) => e?.type === 'text' || e?.type === 'qr' || e?.type === 'barcode');
  if (target?.type === 'text') {
    update(store, [target.id], { text: appendToken(target.text, token(fieldId)) }, { label: 'Insert field' });
  } else if (target?.type === 'qr' || target?.type === 'barcode') {
    update(store, [target.id], { data: appendToken(target.data, token(fieldId)) }, { label: 'Insert field' });
  } else {
    const id = insertElement(store, 'text');
    update(store, [id], { text: token(fieldId) }, { label: 'Insert field' });
  }
}

/** Which field card was open, per label, so a reload comes back to it (this tab only). */
const openKey = (where: string) => `p1l.editor.openField.${where}`;

export function readOpenField(where: string): string | null {
  try {
    return sessionStorage.getItem(openKey(where));
  } catch {
    return null;
  }
}

export function writeOpenField(where: string, fieldId: string | null): void {
  try {
    if (fieldId === null) sessionStorage.removeItem(openKey(where));
    else sessionStorage.setItem(openKey(where), fieldId);
  } catch {
    // Storage unavailable (private mode): the card simply starts closed.
  }
}

/** The template's fields: the blanks filled in at print time. `embedded` drops the panel header (inspector use). */
export function FieldsPanel({ embedded = false }: { embedded?: boolean }) {
  const store = useEditorStore();
  const fields = useEditor((st) => st.doc.fields);
  // Keyed by the route: it names the saved label (template ids repeat across copies).
  const [where] = useState(() => (typeof location === 'undefined' ? '' : location.hash));
  const [open, setOpenState] = useState<string | null>(() => readOpenField(where));
  const setOpen = (id: string | null) => {
    setOpenState(id);
    writeOpenField(where, id);
  };

  const add = (type: FieldType) => setOpen(addField(store, type));
  const addItems: MenuEntry[] = TYPES.map((t) => ({ label: FIELD_TYPE_LABELS[t], icon: TYPE_ICONS[t], onSelect: () => add(t) }));
  const addButton = (variant: 'primary' | 'ghost' | 'secondary') => (
    <Menu
      align="start"
      items={addItems}
      trigger={
        <Button size="sm" variant={variant} icon={<Plus />} data-testid="fields-add">
          Add field
        </Button>
      }
    />
  );

  const list = fields ?? [];
  return (
    <div className={embedded ? ps.panel : `${ps.panel} ${s.standalone}`} data-testid="fields-panel">
      {list.length === 0 ? (
        <div className={embedded ? undefined : ps.empty}>
          <EmptyState icon={<Braces />} title="No fields yet" action={addButton('primary')}>
            Fields are the blanks you fill in when you print: a location, a date, a serial number. Add one, then put it in any text as{' '}
            {'{location}'}.
          </EmptyState>
        </div>
      ) : (
        <>
          <ul className={s.list}>
            {list.map((f, i) => (
              <FieldItem
                key={f.id}
                field={f}
                index={i}
                count={list.length}
                open={open === f.id}
                onToggle={() => setOpen(open === f.id ? null : f.id)}
                onRenamed={(id) => setOpen(id)}
              />
            ))}
          </ul>
          <div className={s.footer}>{addButton(embedded ? 'ghost' : 'secondary')}</div>
        </>
      )}
    </div>
  );
}

function FieldItem({
  field,
  index,
  count,
  open,
  onToggle,
  onRenamed,
}: {
  field: Field;
  index: number;
  count: number;
  open: boolean;
  onToggle: () => void;
  onRenamed: (id: string) => void;
}) {
  const store = useEditorStore();
  const name = field.label || field.id;
  const remove = () => {
    removeField(store, field.id);
    toast(`Deleted field “${name}”`, { action: { label: 'Undo', onClick: () => store.undo() } });
  };
  const menu: MenuEntry[] = [
    { label: 'Move up', icon: <ArrowUp size={16} />, disabled: index === 0, onSelect: () => moveField(store, field.id, index - 1) },
    { label: 'Move down', icon: <ArrowDown size={16} />, disabled: index === count - 1, onSelect: () => moveField(store, field.id, index + 1) },
    'separator',
    { label: 'Delete field', icon: <Trash2 size={16} />, danger: true, onSelect: remove },
  ];

  return (
    <li className={s.item} data-open={open} data-testid={`field-${field.id}`}>
      <div className={s.head}>
        <button type="button" className={s.toggle} aria-expanded={open} onClick={onToggle}>
          {TYPE_ICONS[field.type]}
          <span className={s.names}>
            <span className={s.label}>
              {name}
              {field.required && (
                <span className={s.required} aria-label="required">
                  {' *'}
                </span>
              )}
            </span>
            <span className={s.id}>{`${token(field.id)} · ${FIELD_TYPE_LABELS[field.type]}`}</span>
          </span>
        </button>
        <IconButton
          size="sm"
          label="Insert into text"
          icon={<TextCursorInput />}
          onClick={() => insertFieldIntoText(store, field.id)}
          data-testid={`field-${field.id}-insert`}
        />
        <Menu items={menu} trigger={<IconButton size="sm" label={`More for ${name}`} icon={<MoreHorizontal />} />} />
      </div>
      {open && <FieldEditor field={field} onRenamed={onRenamed} />}
    </li>
  );
}

function FieldEditor({ field, onRenamed }: { field: Field; onRenamed: (id: string) => void }) {
  const store = useEditorStore();
  const doc = useEditor((st) => st.doc);
  const taken = useMemo(() => {
    const ids = new Set<string>();
    for (const id of collectIds(doc)) ids.add(id.replace(/^zone:/, ''));
    for (const f of doc.fields ?? []) ids.add(f.id);
    return ids;
  }, [doc]);
  const [idDraft, setIdDraft] = useState(field.id);
  const idError = fieldIdError(idDraft, field.id, taken);
  const set = (patch: Record<string, unknown>) => updateField(store, field.id, patch);

  // While the id is still the automatic one (from "Add field" or from the label), it follows the label.
  const commitLabel = (label: string) => {
    if (label === field.label) return;
    const next = autoIdFor(field, label, taken);
    if (next === undefined) return set({ label });
    renameField(store, field.id, next, { label });
    setIdDraft(next);
    onRenamed(next);
  };
  const t = (prop: string) => `field-${field.id}-${prop}`;

  const commitId = () => {
    if (idDraft === field.id) return;
    if (idError) {
      setIdDraft(field.id);
      return;
    }
    renameField(store, field.id, idDraft);
    onRenamed(idDraft);
  };

  return (
    <div className={s.body}>
      <Row testId={t('label')} label="Label">
        <CommitText aria-label="Field label" value={field.label} placeholder="Location" onCommit={commitLabel} />
      </Row>
      <Row testId={t('id')} label="Id">
        <TextField
          aria-label="Field id"
          value={idDraft}
          invalid={idError !== null}
          spellCheck={false}
          onChange={(e) => setIdDraft(e.target.value)}
          onBlur={commitId}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            else if (e.key === 'Escape') setIdDraft(field.id);
          }}
        />
      </Row>
      {idError && <p className={s.error}>{idError}</p>}
      <Row testId={t('type')} label="Type">
        <Select
          aria-label="Field type"
          value={field.type}
          options={TYPES.map((ty) => ({ value: ty, label: FIELD_TYPE_LABELS[ty] }))}
          onChange={(e) => set(retypePatch(field, e.target.value as FieldType))}
        />
      </Row>
      <DefaultRow field={field} set={set} testId={t('default')} />
      {(field.type === 'text' || field.type === 'multiline') && (
        <Row testId={t('placeholder')} label="Example">
          <CommitText aria-label="Example shown greyed out" value={field.placeholder ?? ''} placeholder="Boiler room B2" onCommit={(v) => set({ placeholder: v || undefined })} />
        </Row>
      )}
      {field.type === 'choice' && <OptionsEditor options={field.options} onChange={(options) => set({ options })} testId={t('options')} />}
      <Row testId={t('required')} label="Required">
        <Switch aria-label="Required at print time" checked={field.required === true} onChange={(on) => set({ required: on || undefined })} label="Must be filled in" />
      </Row>
    </div>
  );
}

function DefaultRow({ field, set, testId }: { field: Field; set: (p: Record<string, unknown>) => void; testId: string }) {
  switch (field.type) {
    case 'text':
    case 'multiline':
      return (
        <Row testId={testId} label="Default">
          <CommitText aria-label="Default value" multiline={field.type === 'multiline'} value={field.default ?? ''} onCommit={(v) => set({ default: v || undefined })} />
        </Row>
      );
    case 'number':
      return (
        <Row testId={testId} label="Default">
          <CommitText
            aria-label="Default value"
            inputMode="decimal"
            value={field.default === undefined ? '' : String(field.default)}
            onCommit={(v) => {
              const n = Number.parseFloat(v.replace(',', '.'));
              set({ default: Number.isFinite(n) ? n : undefined });
            }}
          />
          <CommitText aria-label="Unit" placeholder="kg" value={field.unit ?? ''} onCommit={(v) => set({ unit: v || undefined })} />
        </Row>
      );
    case 'date': {
      const mode = field.default === undefined ? 'none' : field.default === 'today' ? 'today' : 'fixed';
      return (
        <Row testId={testId} label="Default">
          <Select
            aria-label="Default value"
            value={mode}
            options={[
              { value: 'none', label: 'None' },
              { value: 'today', label: 'Today' },
              { value: 'fixed', label: 'A date' },
            ]}
            onChange={(e) => {
              const v = e.target.value;
              set({ default: v === 'none' ? undefined : v === 'today' ? 'today' : new Date().toISOString().slice(0, 10) });
            }}
          />
          {mode === 'fixed' && (
            <TextField type="date" aria-label="Default date" value={field.default ?? ''} onChange={(e) => e.target.value && set({ default: e.target.value })} />
          )}
        </Row>
      );
    }
    case 'choice':
      return (
        <Row testId={testId} label="Default">
          <Select
            aria-label="Default value"
            value={field.default ?? ''}
            options={[{ value: '', label: 'None' }, ...field.options.map((o) => ({ value: optionValue(o), label: optionLabel(o) }))]}
            onChange={(e) => set({ default: e.target.value || undefined })}
          />
        </Row>
      );
    case 'counter':
      return (
        <>
          <Row testId={testId} label="Starts at">
            <NumberField aria-label="First number" value={field.start ?? 1} onChange={(v) => set({ start: Math.round(v) })} />
            <NumberField aria-label="Zero-pad to digits" prefix="#" value={field.pad ?? 1} min={1} max={12} onChange={(v) => set({ pad: Math.round(v) === 1 ? undefined : Math.round(v) })} />
          </Row>
          <Row testId={`${testId}-step`} label="Step">
            <NumberField
              aria-label="Step: added per label"
              value={field.step ?? 1}
              onChange={(v) => {
                const step = Math.round(v);
                set({ step: step === 1 || step === 0 ? undefined : step });
              }}
            />
          </Row>
          <Row testId={`${testId}-affix`} label="Text around">
            <CommitText aria-label="Prefix" placeholder="WS-" value={field.prefix ?? ''} onCommit={(v) => set({ prefix: v || undefined })} />
            <CommitText aria-label="Suffix" placeholder="-A" value={field.suffix ?? ''} onCommit={(v) => set({ suffix: v || undefined })} />
          </Row>
        </>
      );
    case 'boolean':
      return (
        <Row testId={testId} label="Default">
          <Switch aria-label="On by default" checked={field.default === true} onChange={(on) => set({ default: on || undefined })} label="On" />
        </Row>
      );
  }
}

function OptionsEditor({ options, onChange, testId }: { options: readonly ChoiceOption[]; onChange: (o: string[]) => void; testId: string }) {
  const values = options.map(optionValue);
  return (
    <div className={s.options} data-testid={testId}>
      {values.map((v, i) => (
        <div key={i} className={s.option}>
          <CommitText
            aria-label={`Option ${i + 1}`}
            value={v}
            onCommit={(nv) => onChange(nv ? values.map((x, j) => (j === i ? nv : x)) : values.filter((_, j) => j !== i || values.length === 1))}
          />
          <IconButton size="sm" label={values.length === 1 ? 'A choice needs one option' : `Remove ${v}`} icon={<X />} disabled={values.length === 1} onClick={() => onChange(values.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => onChange([...values, `Option ${values.length + 1}`])}>
        Add option
      </Button>
    </div>
  );
}
