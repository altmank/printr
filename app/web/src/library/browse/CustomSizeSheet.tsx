import { Bookmark, Plus, X } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { addRoll, removeRoll, ROLL_SUGGESTIONS, useSettings, type CustomRoll } from '@/app/settings';
import { labelDims } from '@/render';
import { Button, cx, NumberField, Segmented, Sheet, toast } from '@/ui';
import s from './CustomSizeSheet.module.css';

/** What the sheet creates: a physical label size in mm. */
export interface CustomSize {
  widthMm: number;
  lengthMm: number;
  gapMm: number;
  orientation: CustomRoll['orientation'];
}

export interface CustomSizeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Create a blank label of this size (the sheet stays open until it resolves). */
  onCreate: (size: CustomSize) => Promise<void>;
}

/** Printable width of the head; stock up to 50 mm fits, the outer millimetre is not printed. */
const PRINTABLE_MM = 48;
const MAX_WIDTH_MM = 50;
const MIN_MM = 10;
const MAX_LENGTH_MM = 200;

const sameSize = (a: CustomSize, b: CustomSize) =>
  a.widthMm === b.widthMm && a.lengthMm === b.lengthMm && a.orientation === b.orientation;
const rollName = (z: CustomSize) => `${z.widthMm} × ${z.lengthMm}`;
const toSize = ({ widthMm, lengthMm, gapMm, orientation }: CustomSize): CustomSize => ({ widthMm, lengthMm, gapMm, orientation });
const FIRST: CustomSize = { widthMm: 40, lengthMm: 60, gapMm: 2, orientation: 'portrait' };

/** "Custom…" on New label: width × length in mm, portrait or landscape, a live paper preview and My rolls. */
export function CustomSizeSheet({ open, onOpenChange, onCreate }: CustomSizeSheetProps) {
  const { rolls } = useSettings();
  const [size, setSize] = useState<CustomSize>(() => toSize(rolls[0] ?? ROLL_SUGGESTIONS[0] ?? FIRST));
  const [busy, setBusy] = useState(false);

  const dims = labelDims(size);
  const saved = rolls.find((r) => sameSize(r, size));
  const suggestions = ROLL_SUGGESTIONS.filter((r) => !rolls.some((m) => sameSize(m, r)));
  const set = (patch: Partial<CustomSize>) => setSize((z) => ({ ...z, ...patch }));

  const create = async () => {
    setBusy(true);
    try {
      await onCreate(size);
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    addRoll({ name: rollName(size), ...size });
    toast.success(`Saved ${rollName(size)} mm to My rolls`);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Custom size"
      description="For label rolls from other brands. Width runs across the print head."
      width={520}
      footer={
        <div className={s.footer}>
          <Button variant="ghost" icon={<Bookmark />} disabled={!!saved} onClick={save}>
            {saved ? 'In My rolls' : 'Save to My rolls'}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void create()}>
            Create label
          </Button>
        </div>
      }
    >
      <div className={s.body}>
        <div className={s.form}>
          <div className={s.dims}>
            <label className={s.field}>
              <span className={s.fieldLabel}>Width</span>
              <NumberField
                aria-label="Width in millimetres"
                value={size.widthMm}
                onChange={(widthMm) => set({ widthMm })}
                min={MIN_MM}
                max={MAX_WIDTH_MM}
                step={1}
                suffix="mm"
              />
            </label>
            <X className={s.times} aria-hidden />
            <label className={s.field}>
              <span className={s.fieldLabel}>Length</span>
              <NumberField
                aria-label="Length in millimetres"
                value={size.lengthMm}
                onChange={(lengthMm) => set({ lengthMm })}
                min={MIN_MM}
                max={MAX_LENGTH_MM}
                step={1}
                suffix="mm"
              />
            </label>
          </div>
          <div className={s.field}>
            <span className={s.fieldLabel}>Design</span>
            <Segmented
              aria-label="Orientation"
              full
              value={size.orientation}
              onChange={(orientation) => set({ orientation })}
              options={[
                { value: 'portrait', label: 'Upright' },
                { value: 'landscape', label: 'Turned' },
              ]}
            />
          </div>
          <p className={s.note}>
            {size.widthMm > PRINTABLE_MM
              ? `The head prints ${PRINTABLE_MM} mm; the outer edge of wider labels stays blank.`
              : size.orientation === 'landscape'
                ? 'Turned: you design along the roll, text reads across the feed.'
                : 'Upright: you design across the roll, as it comes out of the printer.'}
          </p>
        </div>

        <div className={s.preview} aria-label={`Preview, ${dims.width} × ${dims.height} dots`}>
          <div className={s.paper} style={{ '--ar': dims.width / dims.height } as CSSProperties} />
          <span className={s.previewMeta}>
            {dims.width} × {dims.height} dots
          </span>
        </div>
      </div>

      {(rolls.length > 0 || suggestions.length > 0) && (
        <div className={s.rolls}>
          <div className={s.fieldLabel}>My rolls</div>
          <div className={s.rollList}>
            {rolls.map((r) => (
              <span key={r.id} className={cx(s.roll, sameSize(r, size) && s.rollOn)}>
                <button type="button" className={s.rollPick} onClick={() => setSize(toSize(r))}>
                  {r.name}
                  {r.orientation === 'landscape' && <span className={s.rollTag}>turned</span>}
                </button>
                <button type="button" className={s.rollRemove} aria-label={`Remove ${r.name}`} onClick={() => removeRoll(r.id)}>
                  <X />
                </button>
              </span>
            ))}
            {suggestions.map((r) => (
              <button
                key={rollName(r) + r.orientation}
                type="button"
                className={cx(s.roll, s.suggestion, sameSize(r, size) && s.rollOn)}
                onClick={() => setSize(toSize(r))}
              >
                <Plus />
                {r.name}
                {r.orientation === 'landscape' && <span className={s.rollTag}>turned</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
