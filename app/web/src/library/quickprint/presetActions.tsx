/**
 * Preset actions shared by Quick print, library cards, Home and History: one-tap print (through the print sheet),
 * save with Undo, rename, update and delete with Undo, and the small name dialog.
 */
import type { FieldValues, Template } from '@p1l/core';
import { useState, type FormEvent } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { labelStore, PRESET_NAME_MAX, presetStore, rollValues, type Preset } from '@/library/store';
import { Button, Dialog, TextField, toast } from '@/ui';
import { prefillQuickPrint } from './handoff';
import { openPrintSheet } from './PrintSheet';
import { valuesForFields } from './values';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A preset's values for printing now: only fields the template still has, dates rolled to today (like last values). */
export function presetValues(preset: Preset, template: Template, now = new Date()): FieldValues {
  return rollValues(template.fields, valuesForFields(template.fields, preset.values), now);
}

/** One-tap print of a preset (print sheet; "Edit first" opens Quick print pre-filled). */
export function usePrintPreset() {
  const [, navigate] = useLocation();
  return (preset: Preset) => {
    const template = labelStore.resolveTemplate(preset.templateId);
    if (!template) {
      toast.error('That label no longer exists');
      return;
    }
    const values = presetValues(preset, template);
    openPrintSheet({
      template,
      labelId: preset.templateId,
      name: template.name,
      values,
      context: `Preset · ${preset.name}`,
      onEdit: () => {
        prefillQuickPrint({ templateId: preset.templateId, values });
        navigate(routes.print(preset.templateId));
      },
    });
  };
}

/** Save values as a preset; Undo removes it (or restores the one it replaced). */
export async function savePreset(templateId: string, name: string, values: FieldValues): Promise<Preset | undefined> {
  const before = presetStore.forTemplate(templateId).find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  try {
    const saved = await presetStore.save(templateId, name, values);
    toast.success(before ? `Updated preset “${saved.name}”` : 'Saved preset', {
      description: before ? undefined : saved.name,
      action: { label: 'Undo', onClick: () => void (before ? presetStore.restore(before) : presetStore.remove(saved.id)) },
    });
    return saved;
  } catch (e) {
    toast.error("Couldn't save the preset", { description: errorText(e) });
    return undefined;
  }
}

export async function updatePreset(preset: Preset, values: FieldValues): Promise<void> {
  await presetStore.update(preset.id, values);
  toast.success(`Updated “${preset.name}”`, { action: { label: 'Undo', onClick: () => void presetStore.restore(preset) } });
}

export async function deletePreset(preset: Preset): Promise<void> {
  const gone = await presetStore.remove(preset.id);
  if (gone) toast(`Deleted preset “${gone.name}”`, { action: { label: 'Undo', onClick: () => void presetStore.restore(gone) } });
}

export interface PresetNameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Starting name. */
  initial: string;
  /** Other presets of the template, to say when a name replaces one. */
  others?: readonly Preset[];
  submitLabel?: string;
  onSubmit: (name: string) => void;
}

/** Name a preset (save or rename). Mount it only while open, so the field starts from `initial` each time. */
export function PresetNameDialog({ open, onOpenChange, title, initial, others = [], submitLabel = 'Save', onSubmit }: PresetNameDialogProps) {
  const [name, setName] = useState(initial);
  const clean = name.replace(/\s+/g, ' ').trim();
  const clash = others.find((p) => p.name.toLowerCase() === clean.toLowerCase() && p.name !== initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Keep the submit from bubbling (through the portal) into a surrounding form, such as Quick print's print form.
    e.stopPropagation();
    if (!clean) return;
    onOpenChange(false);
    onSubmit(clean);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      width={420}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="preset-name" disabled={!clean}>
            {clash ? 'Replace' : submitLabel}
          </Button>
        </>
      }
    >
      <form id="preset-name" onSubmit={submit}>
        <TextField
          aria-label="Preset name"
          value={name}
          maxLength={PRESET_NAME_MAX}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Kitchen freezer"
          style={{ width: '100%' }}
        />
        {clash && <p style={{ marginTop: 'var(--sp-2)', color: 'var(--ink-2)', fontSize: 'var(--text-sm)' }}>Replaces the values of “{clash.name}”.</p>}
      </form>
    </Dialog>
  );
}
