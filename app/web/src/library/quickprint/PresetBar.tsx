/**
 * Quick print's presets: chips above the form. A chip fills the form with its values (still editable); its menu prints
 * it at once (print sheet), updates it with the form's values, renames, pins it to Home or deletes it.
 * "Save as preset" names the form's current values.
 */
import type { FieldValues, Template } from '@p1l/core';
import { BookmarkPlus, Check, MoreHorizontal, Pencil, Pin, PinOff, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { presetStore, usePresets, type Preset } from '@/library/store';
import { Button, Menu, cx } from '@/ui';
import { deletePreset, PresetNameDialog, presetValues, savePreset, updatePreset, usePrintPreset } from './presetActions';
import { suggestPresetName } from './values';
import s from './PresetBar.module.css';

export interface PresetBarProps {
  templateId: string;
  template: Template;
  /** The form's current values. */
  values: FieldValues;
  onApply: (values: FieldValues) => void;
  className?: string;
}

/** The form holds exactly the preset's values (for the fields the template has). */
function matches(preset: Preset, template: Template, values: FieldValues): boolean {
  const want = presetValues(preset, template);
  const keys = Object.keys(want);
  return keys.length > 0 && keys.every((k) => values[k] === want[k]);
}

type Naming = { mode: 'save' } | { mode: 'rename'; preset: Preset };

export function PresetBar({ templateId, template, values, onApply, className }: PresetBarProps) {
  const presets = usePresets(templateId);
  const printPreset = usePrintPreset();
  const [naming, setNaming] = useState<Naming | null>(null);

  return (
    <section className={cx(s.bar, className)} aria-label="Presets">
      <div className={s.head}>
        <span className={s.title}>Presets</span>
        <Button size="sm" variant="ghost" icon={<BookmarkPlus />} onClick={() => setNaming({ mode: 'save' })}>
          Save as preset
        </Button>
      </div>
      {presets.length > 0 ? (
        <ul className={s.chips}>
          {presets.map((p) => {
            const on = matches(p, template, values);
            return (
              <li key={p.id} className={cx(s.chip, on && s.on)}>
                <button
                  type="button"
                  className={s.chipMain}
                  aria-pressed={on}
                  title={`Fill in “${p.name}”`}
                  onClick={() => onApply(presetValues(p, template))}
                >
                  {on && <Check aria-hidden className={s.check} />}
                  {p.favorite && !on && <Pin aria-hidden className={s.pin} />}
                  <span className={s.chipName}>{p.name}</span>
                </button>
                <Menu
                  trigger={
                    <button type="button" className={s.chipMore} aria-label={`More for preset ${p.name}`}>
                      <MoreHorizontal aria-hidden />
                    </button>
                  }
                  items={[
                    { label: 'Print now', icon: <Printer />, onSelect: () => printPreset(p) },
                    { label: 'Update with these values', icon: <RefreshCw />, disabled: on, onSelect: () => void updatePreset(p, values) },
                    { label: 'Rename', icon: <Pencil />, onSelect: () => setNaming({ mode: 'rename', preset: p }) },
                    p.favorite
                      ? { label: 'Unpin from Home', icon: <PinOff />, onSelect: () => void presetStore.setFavorite(p.id, false) }
                      : { label: 'Pin to Home', icon: <Pin />, onSelect: () => void presetStore.setFavorite(p.id, true) },
                    'separator',
                    { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => void deletePreset(p) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={s.empty}>Save values you print often, then fill them in with one tap.</p>
      )}
      {naming && (
        <PresetNameDialog
          open
          onOpenChange={(o) => !o && setNaming(null)}
          title={naming.mode === 'save' ? 'Save as preset' : 'Rename preset'}
          initial={naming.mode === 'save' ? suggestPresetName(template.name, template, values) : naming.preset.name}
          others={presets}
          submitLabel={naming.mode === 'save' ? 'Save' : 'Rename'}
          onSubmit={(name) => {
            if (naming.mode === 'save') void savePreset(templateId, name, values);
            else void presetStore.rename(naming.preset.id, name);
          }}
        />
      )}
    </section>
  );
}
