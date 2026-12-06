import { useState } from 'react';
import { RectangleHorizontal, RectangleVertical, Trash2 } from 'lucide-react';
import { DOTS_PER_MM } from '@p1l/core';
import { addRoll, removeRoll, ROLL_SUGGESTIONS, setSettings, useSettings, type CustomRoll } from '@/app/settings';
import { Button, Field, IconButton, NumberField, Segmented, TextField, cx } from '@/ui';
import { checkSpec, LIMITS, PRESETS, presetFor, type MediaSpec, type Orientation, type SpecIssue } from './spec';
import s from './MediaSizePanel.module.css';

const CUSTOM = 'custom';
const CHOICES = [...PRESETS.map((p) => ({ value: p.key, label: `${p.name} mm` })), { value: CUSTOM, label: 'Custom…' }];
const ORIENTATIONS = [
  { value: 'portrait' as Orientation, label: 'Across', title: 'Design runs across the print head', icon: <RectangleHorizontal /> },
  { value: 'landscape' as Orientation, label: 'Turned', title: 'Design turned 90° onto the label', icon: <RectangleVertical /> },
];

const fmt = (v: number) => String(Math.round(v * 10) / 10);
const specOf = (r: Omit<CustomRoll, 'id' | 'name'>): MediaSpec => ({ widthMm: r.widthMm, lengthMm: r.lengthMm, gapMm: r.gapMm, orientation: r.orientation });
const sameSize = (a: MediaSpec, b: MediaSpec) => a.widthMm === b.widthMm && a.lengthMm === b.lengthMm && a.gapMm === b.gapMm && a.orientation === b.orientation;
const issueFor = (issues: readonly SpecIssue[], field: keyof MediaSpec) => issues.find((i) => i.field === field);

/**
 * Label stock picker: presets, a custom size form, "My rolls" and the print-offset nudge. Controlled for the size;
 * rolls and offset are app settings ('@/app/settings'), shared with Settings › Labels/Printer.
 */
export function MediaSizePanel({ value, onChange }: { value: MediaSpec; onChange: (spec: MediaSpec) => void }) {
  const { rolls, printOffset } = useSettings();
  const [custom, setCustom] = useState(() => !presetFor(value));
  const [rollName, setRollName] = useState('');
  const issues = checkSpec(value);
  const hasError = issues.some((i) => i.level === 'error');
  const choice = custom ? CUSTOM : (presetFor(value)?.key ?? CUSTOM);
  const set = (patch: Partial<MediaSpec>) => onChange({ ...value, ...patch });

  const pick = (c: string) => {
    setCustom(c === CUSTOM);
    const p = PRESETS.find((x) => x.key === c);
    if (p) set({ widthMm: p.widthMm, lengthMm: p.lengthMm });
  };

  const mm = (field: 'widthMm' | 'lengthMm' | 'gapMm', label: string) => {
    const issue = issueFor(issues, field);
    return (
      <Field label={label} error={issue?.level === 'error' ? issue.message : undefined}>
        {() => (
          <NumberField
            aria-label={label}
            value={value[field]}
            onChange={(v) => set({ [field]: v })}
            suffix="mm"
            step={0.5}
            precision={1}
            min={LIMITS[field].min}
            max={LIMITS[field].max}
          />
        )}
      </Field>
    );
  };

  const warnings = issues.filter((i) => i.level === 'warning');

  return (
    <div className={s.root} data-testid="media-size-panel">
      <section className={s.section}>
        <h4 className={s.heading}>Label size</h4>
        <Segmented aria-label="Label size" full value={choice} options={CHOICES} onChange={pick} />
        {choice === CUSTOM && (
          <div className={s.form}>
            <div className={s.chips} role="group" aria-label="Common sizes">
              {ROLL_SUGGESTIONS.map((r) => (
                <button key={r.name} type="button" className={s.chip} aria-pressed={sameSize(specOf(r), value)} onClick={() => onChange(specOf(r))}>
                  {r.name}
                </button>
              ))}
            </div>
            <div className={s.pair}>
              {mm('widthMm', 'Width')}
              {mm('lengthMm', 'Length')}
            </div>
            <div className={s.pair}>
              {mm('gapMm', 'Gap')}
              <Field label="Orientation">
                {() => <Segmented aria-label="Orientation" full value={value.orientation} options={ORIENTATIONS} onChange={(o) => set({ orientation: o })} />}
              </Field>
            </div>
          </div>
        )}
        <p className={s.summary}>
          {fmt(value.widthMm)} × {fmt(value.lengthMm)} mm · gap {fmt(value.gapMm)} mm{value.orientation === 'landscape' ? ' · turned 90°' : ''}
        </p>
        {warnings.map((w) => (
          <p key={w.message} className={s.warning} role="note">{w.message}</p>
        ))}
      </section>

      <section className={s.section}>
        <h4 className={s.heading}>My rolls</h4>
        {rolls.length === 0 ? (
          <p className={s.empty}>Save a size you use often and it shows up here.</p>
        ) : (
          <ul className={s.rolls}>
            {rolls.map((r) => {
              const spec = specOf(r);
              const active = sameSize(spec, value);
              return (
                <li key={r.id} className={cx(s.roll, active && s.active)}>
                  <button
                    type="button"
                    className={s.rollPick}
                    aria-pressed={active}
                    onClick={() => {
                      setCustom(!presetFor(spec));
                      onChange(spec);
                    }}
                  >
                    <span className={s.rollName}>{r.name}</span>
                    <span className={s.rollSize}>{fmt(r.widthMm)} × {fmt(r.lengthMm)} mm</span>
                  </button>
                  <IconButton size="sm" label={`Remove ${r.name}`} icon={<Trash2 />} onClick={() => removeRoll(r.id)} />
                </li>
              );
            })}
          </ul>
        )}
        <form
          className={s.save}
          onSubmit={(e) => {
            e.preventDefault();
            addRoll({ ...value, name: rollName.trim() || `${fmt(value.widthMm)} × ${fmt(value.lengthMm)}` });
            setRollName('');
          }}
        >
          <TextField aria-label="Roll name" placeholder={`${fmt(value.widthMm)} × ${fmt(value.lengthMm)} mm`} value={rollName} onChange={(e) => setRollName(e.target.value)} />
          <Button type="submit" disabled={hasError}>Save roll</Button>
        </form>
      </section>

      <section className={s.section}>
        <h4 className={s.heading}>Print offset</h4>
        <p className={s.empty}>Nudge every print if it lands off-centre. 8 dots = 1 mm. Applies on this device.</p>
        <div className={s.pair}>
          {(['x', 'y'] as const).map((k) => (
            <NumberField
              key={k}
              aria-label={k === 'x' ? 'Offset across' : 'Offset along feed'}
              prefix={k === 'x' ? '↔' : '↕'}
              suffix="dots"
              value={printOffset[k]}
              min={LIMITS.offset.min}
              max={LIMITS.offset.max}
              step={1}
              precision={0}
              onChange={(v) => setSettings({ printOffset: { ...printOffset, [k]: Math.round(v) } })}
            />
          ))}
        </div>
        {(printOffset.x !== 0 || printOffset.y !== 0) && (
          <p className={s.summary}>
            {fmt(printOffset.x / DOTS_PER_MM)} mm across, {fmt(printOffset.y / DOTS_PER_MM)} mm along ·{' '}
            <button type="button" className={s.link} onClick={() => setSettings({ printOffset: { x: 0, y: 0 } })}>Reset</button>
          </p>
        )}
      </section>
    </div>
  );
}
