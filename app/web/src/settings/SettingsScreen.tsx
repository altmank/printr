import {
  ArrowLeft, Bot, Download, History, Info, Moon, Plus, Printer, Ruler, Sliders, Sun, SunMoon, Trash2, Upload,
} from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import {
  addRoll, KEEP_CONNECTED_MAX_MIN, KEEP_CONNECTED_PRESETS, removeRoll, ROLL_SUGGESTIONS, setSettings, useSettings, type CustomRoll, type Settings,
} from '@/app/settings';
import { HISTORY_CAP, printHistory, useHistory } from '@/library/store';
import { exportLabelsToFile, importLabelsFromFile } from '@/library/store/files';
import { getPlatform } from '@/platform';
import { PrinterChip, printerStore, usePrinter } from '@/printer';
import {
  Badge, Button, Dialog, IconButton, NumberField, Segmented, Select, Switch, TextField, toast, useTheme, type ThemePref,
} from '@/ui';
import { Group, Row } from './rows';
import { TemplateSources } from './TemplateSources';
import { UpdateRow } from './UpdateRow';
import { AGENT_BRIDGE_URL, useAgentModule, type AgentModule } from './agent-link';
import s from './Settings.module.css';

/** Settings: printer, labels and rolls, images, app, agent link (desktop), data, about. One column, grouped rows. */
export function SettingsScreen() {
  const [, navigate] = useLocation();
  const settings = useSettings();
  const { pref, setPref } = useTheme();
  const platform = safePlatform();
  const desktop = platform?.kind !== 'android';

  return (
    <div className={s.screen}>
      <header className={s.header}>
        <IconButton label="Back" icon={<ArrowLeft />} onClick={() => navigate(routes.home)} />
        <h1>Settings</h1>
      </header>

      <main className={s.body}>
        <Group icon={<Printer />} title="Printer">
          <Row title="Connection" hint="PrintR reconnects to the last printer automatically.">
            <PrinterChip compact={false} />
          </Row>
          <KeepConnectedRow value={settings.keepConnectedMin} />
          <Row title="Print offset" hint="Nudge everything if prints land off-centre on your rolls. 8 dots = 1 mm.">
            <div className={s.pair}>
              <NumberField
                aria-label="Offset across"
                prefix="↔"
                suffix="dots"
                value={settings.printOffset.x}
                min={-40}
                max={40}
                onChange={(x) => setSettings({ printOffset: { ...settings.printOffset, x: x ?? 0 } })}
              />
              <NumberField
                aria-label="Offset along feed"
                prefix="↕"
                suffix="dots"
                value={settings.printOffset.y}
                min={-40}
                max={40}
                onChange={(y) => setSettings({ printOffset: { ...settings.printOffset, y: y ?? 0 } })}
              />
            </div>
          </Row>
        </Group>

        <Group icon={<Ruler />} title="Labels">
          <Row title="Units">
            <Segmented
              aria-label="Units"
              value={settings.units}
              options={[{ value: 'mm', label: 'mm' }, { value: 'dots', label: 'dots' }]}
              onChange={(units) => setSettings({ units })}
            />
          </Row>
          <Row title="Snap to grid and guides">
            <Switch aria-label="Snapping" checked={settings.snapping} onChange={(snapping) => setSettings({ snapping })} />
          </Row>
          <Row title="Show safe margin" hint="A dashed line where the printer may clip.">
            <Switch
              aria-label="Show safe margin"
              checked={settings.showSafeMargin}
              onChange={(showSafeMargin) => setSettings({ showSafeMargin })}
            />
          </Row>
          <Row title="Date format" hint="Used by “Today” and other date presets.">
            <Select
              aria-label="Date format"
              value={settings.dateFormat}
              onChange={(e) => setSettings({ dateFormat: e.target.value as Settings['dateFormat'] })}
              options={DATE_FORMATS.map((f) => ({ value: f, label: `${sampleDate(f)}` }))}
            />
          </Row>
          <MyRolls rolls={settings.rolls} />
        </Group>

        <Group icon={<Sliders />} title="Images">
          <Row title="Default dither" hint="How photos and logos become black dots. You can change it per image.">
            <Select
              aria-label="Default dither"
              value={settings.dither}
              onChange={(e) => setSettings({ dither: e.target.value as Settings['dither'] })}
              options={[
                { value: 'atkinson', label: 'Atkinson (crisp)' },
                { value: 'floyd-steinberg', label: 'Floyd–Steinberg (smooth)' },
                { value: 'ordered', label: 'Ordered (pattern)' },
                { value: 'threshold', label: 'Threshold (logos)' },
              ]}
            />
          </Row>
        </Group>

        <Group icon={<SunMoon />} title="App">
          <Row title="Appearance">
            <Segmented<ThemePref>
              aria-label="Appearance"
              value={pref}
              options={[
                { value: 'system', label: 'Auto', icon: <SunMoon /> },
                { value: 'light', label: 'Light', icon: <Sun /> },
                { value: 'dark', label: 'Dark', icon: <Moon /> },
              ]}
              onChange={setPref}
            />
          </Row>
          {!desktop && (
            <Row title="Haptics" hint="A tap when a print finishes or an element snaps.">
              <Switch aria-label="Haptics" checked={settings.haptics} onChange={(haptics) => setSettings({ haptics })} />
            </Row>
          )}
        </Group>

        {desktop && <AgentLinkGroup />}

        <TemplateSources />

        <Group icon={<Download />} title="Your labels">
          <Row title="Back up" hint="Save all your labels to one .json file.">
            <Button icon={<Download />} onClick={() => void runExport()}>
              Export…
            </Button>
          </Row>
          <Row title="Restore" hint="Add labels from a PrintR backup. Nothing is overwritten.">
            <Button icon={<Upload />} onClick={() => void runImport()}>
              Import…
            </Button>
          </Row>
        </Group>

        <PrintHistoryGroup keep={settings.printHistory} />

        <Group icon={<Info />} title="About">
          <Row title="PrintR" hint="Labels for the REEKON P1L, made on your device. No account, no cloud.">
            <span className={s.muted}>{platform?.app.version ?? 'dev'}</span>
          </Row>
          {platform?.updates && <UpdateRow updates={platform.updates} />}
        </Group>
      </main>
    </div>
  );
}

// ── Print history ─────────────────────────────────────────────────────────────────────────────────────────────

function PrintHistoryGroup({ keep }: { keep: boolean }) {
  const [, navigate] = useLocation();
  const count = useHistory().length;
  const [confirm, setConfirm] = useState(false);
  const kept = count === 0 ? 'Nothing kept yet.' : `${count} print${count === 1 ? '' : 's'} kept.`;
  return (
    <Group icon={<History />} title="Print history">
      <Row title="Keep print history" hint={`Every label you print, with its values, to print again (the last ${HISTORY_CAP}). ${kept}`}>
        <Switch aria-label="Keep print history" checked={keep} onChange={(printHistory) => setSettings({ printHistory })} />
      </Row>
      <Row title="History" hint="Stays on this device. Your labels and presets are kept apart.">
        <span className={s.inline}>
          <Button disabled={count === 0} onClick={() => navigate(routes.history)}>
            Open
          </Button>
          <Button icon={<Trash2 />} disabled={count === 0} onClick={() => setConfirm(true)}>
            Clear…
          </Button>
        </span>
      </Row>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Clear print history?"
        description={`Removes ${count === 1 ? 'the one print' : `all ${count} prints`} from this device. Your labels and presets stay.`}
        width={420}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              icon={<Trash2 />}
              onClick={() => {
                setConfirm(false);
                void printHistory.clear().then(() => toast('Print history cleared'));
              }}
            >
              Clear history
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </Group>
  );
}

// ── Rows ──────────────────────────────────────────────────────────────────────────────────────────────────────

// ── My rolls ──────────────────────────────────────────────────────────────────────────────────────────────────

function MyRolls({ rolls }: { rolls: readonly CustomRoll[] }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Row title="My rolls" hint="Third-party label sizes. They appear after 50 × 30 and 50 × 80 everywhere you pick a size.">
        <Button icon={<Plus />} onClick={() => setEditing(true)}>
          Add size
        </Button>
      </Row>
      {rolls.map((r) => (
        <div key={r.id} className={s.subRow}>
          <RollGlyph roll={r} />
          <div className={s.rowText}>
            <div className={s.rowTitle}>{r.name}</div>
            <div className={s.rowHint}>
              {r.widthMm} × {r.lengthMm} mm · gap {r.gapMm} mm · {r.orientation}
            </div>
          </div>
          <IconButton label={`Remove ${r.name}`} icon={<Trash2 />} onClick={() => removeRoll(r.id)} />
        </div>
      ))}
      <RollDialog open={editing} onOpenChange={setEditing} />
    </>
  );
}

/** Tiny proportional label outline. */
function RollGlyph({ roll }: { roll: Pick<CustomRoll, 'widthMm' | 'lengthMm' | 'orientation'> }) {
  const [w, h] = roll.orientation === 'landscape' ? [roll.lengthMm, roll.widthMm] : [roll.widthMm, roll.lengthMm];
  const k = 28 / Math.max(w, h);
  return (
    <span className={s.glyph} aria-hidden>
      <span style={{ width: w * k, height: h * k }} />
    </span>
  );
}

const MAX_WIDTH_MM = 48; // print head: 384 dots / 8

function RollDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const first = ROLL_SUGGESTIONS[0] ?? { name: '40 × 60', widthMm: 40, lengthMm: 60, gapMm: 2, orientation: 'portrait' as const };
  const [draft, setDraft] = useState<Omit<CustomRoll, 'id'>>(first);
  const [named, setNamed] = useState(false);
  const set = (patch: Partial<Omit<CustomRoll, 'id'>>) =>
    setDraft((d) => {
      const n = { ...d, ...patch };
      return named ? n : { ...n, name: `${n.widthMm} × ${n.lengthMm}` };
    });
  const tooWide = draft.widthMm > MAX_WIDTH_MM;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a label size"
      description="Measure one label on the roll, without the backing paper."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={tooWide || draft.widthMm <= 0 || draft.lengthMm <= 0}
            onClick={() => {
              addRoll(draft);
              toast.success(`Added ${draft.name}`);
              onOpenChange(false);
            }}
          >
            Save size
          </Button>
        </>
      }
    >
      <div className={s.chips}>
        {ROLL_SUGGESTIONS.map((r) => (
          <button
            key={r.name}
            type="button"
            className={s.chip}
            aria-pressed={draft.widthMm === r.widthMm && draft.lengthMm === r.lengthMm}
            onClick={() => {
              setNamed(false);
              setDraft(r);
            }}
          >
            {r.name}
          </button>
        ))}
      </div>
      <div className={s.rollForm}>
        <div className={s.rollPreview}>
          <RollGlyph roll={draft} />
        </div>
        <label className={s.formRow}>
          <span>Width</span>
          <NumberField aria-label="Width" suffix="mm" value={draft.widthMm} min={10} max={60} onChange={(v) => set({ widthMm: v ?? draft.widthMm })} />
        </label>
        <label className={s.formRow}>
          <span>Length</span>
          <NumberField aria-label="Length" suffix="mm" value={draft.lengthMm} min={10} max={200} onChange={(v) => set({ lengthMm: v ?? draft.lengthMm })} />
        </label>
        <label className={s.formRow}>
          <span>Gap</span>
          <NumberField aria-label="Gap" suffix="mm" value={draft.gapMm} min={0} max={10} step={0.5} precision={1} onChange={(v) => set({ gapMm: v ?? draft.gapMm })} />
        </label>
        <div className={s.formRow}>
          <span>Orientation</span>
          <Segmented
            aria-label="Orientation"
            value={draft.orientation}
            options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]}
            onChange={(orientation) => set({ orientation })}
          />
        </div>
        <label className={s.formRow}>
          <span>Name</span>
          <TextField
          aria-label="Name"
          value={draft.name}
          onChange={(e) => {
            setNamed(true);
            setDraft((d) => ({ ...d, name: e.target.value }));
          }}
          />
        </label>
        {tooWide && <p className={s.warn}>The P1L prints at most 48 mm wide.</p>}
      </div>
    </Dialog>
  );
}

// ── Agent link (desktop) ──────────────────────────────────────────────────────────────────────────────────────

function AgentLinkGroup() {
  const { status, mod } = useAgentModule();
  return (
    <Group icon={<Bot />} title="Agent link">
      {mod ? (
        <AgentLinkLive mod={mod} />
      ) : (
        <Row
          title="Let an AI agent on this PC use PrintR"
          hint={status === 'loading' ? 'Loading…' : 'Not included in this build yet.'}
        >
          <Switch aria-label="Agent link" checked={false} disabled onChange={() => {}} />
        </Row>
      )}
    </Group>
  );
}

function AgentLinkLive({ mod }: { mod: AgentModule }) {
  const st = mod.useAgentLinkState();
  const badge =
    st.phase === 'connected' ? (
      <Badge tone="success" dot>
        Connected{st.peer ? ` · ${st.peer.name}` : ''}
      </Badge>
    ) : st.phase === 'connecting' ? (
      <Badge tone="accent" dot>
        {st.error ?? 'Waiting for agent…'}
      </Badge>
    ) : st.phase === 'error' ? (
      <Badge tone="danger" dot>
        {st.error ?? 'Error'}
      </Badge>
    ) : (
      <Badge>Off</Badge>
    );
  return (
    <>
      <Row
        title="Let an AI agent on this PC use PrintR"
        hint="It can find, edit and save labels. It always asks before printing. Only this computer can connect."
      >
        <Switch
          aria-label="Agent link"
          checked={st.enabled}
          onChange={(on) => {
            setSettings({ agentLink: on });
            mod.setAgentLinkEnabled(on);
          }}
        />
      </Row>
      <Row title="Status" hint={<code className={s.code}>{st.bridgeUrl || AGENT_BRIDGE_URL}</code>}>
        <div className={s.pair}>
          {badge}
          {st.phase === 'connected' && (
            <Button size="sm" variant="ghost" onClick={() => mod.disconnectAgent()}>
              Disconnect
            </Button>
          )}
        </div>
      </Row>
    </>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────

const DATE_FORMATS: Settings['dateFormat'][] = ['DD MMM YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'];

function sampleDate(f: Settings['dateFormat']): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const mmm = d.toLocaleString('en', { month: 'short' });
  const y = d.getFullYear();
  return f === 'DD MMM YYYY' ? `${dd} ${mmm} ${y}` : f === 'YYYY-MM-DD' ? `${y}-${mm}-${dd}` : f === 'DD/MM/YYYY' ? `${dd}/${mm}/${y}` : `${mm}/${dd}/${y}`;
}

function safePlatform() {
  try {
    return getPlatform();
  } catch {
    return null;
  }
}

async function runExport() {
  try {
    const r = await exportLabelsToFile();
    if (r === 'saved') toast.success('Labels exported');
  } catch (e) {
    toast.error(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function runImport() {
  try {
    const n = await importLabelsFromFile();
    if (n > 0) toast.success(`Imported ${n} label${n === 1 ? '' : 's'}`);
  } catch (e) {
    toast.error(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

type KeepChoice = '1' | '5' | '30' | 'custom' | 'always';

/** "Keep printer connected": presets, any number of minutes, or always; plus Disconnect now. */
function KeepConnectedRow({ value }: { value: number | null }) {
  const printer = usePrinter();
  const isPreset = value !== null && (KEEP_CONNECTED_PRESETS as readonly number[]).includes(value);
  const [custom, setCustom] = useState(!isPreset && value !== null);
  const choice: KeepChoice = value === null ? 'always' : custom || !isPreset ? 'custom' : (String(value) as KeepChoice);
  const linked = printer.state === 'connected' || printer.state === 'printing';
  const hint =
    value === null
      ? 'The printer stays connected until you disconnect it.'
      : `Disconnects after ${value} min idle; the next print reconnects by itself.`;
  return (
    <Row title="Keep printer connected" hint={hint}>
      <div className={s.keep}>
        <Segmented<KeepChoice>
          aria-label="Keep printer connected"
          value={choice}
          options={[
            { value: '1', label: '1 min' },
            { value: '5', label: '5 min' },
            { value: '30', label: '30 min' },
            { value: 'custom', label: 'Custom' },
            { value: 'always', label: 'Always' },
          ]}
          onChange={(c) => {
            setCustom(c === 'custom');
            if (c === 'always') setSettings({ keepConnectedMin: null });
            else if (c !== 'custom') setSettings({ keepConnectedMin: Number(c) });
            else if (value === null) setSettings({ keepConnectedMin: 10 });
          }}
        />
        <div className={s.keepActions}>
          {choice === 'custom' && (
            <NumberField
              aria-label="Minutes to keep connected"
              suffix="min"
              value={value ?? 10}
              min={1}
              max={KEEP_CONNECTED_MAX_MIN}
              step={1}
              onChange={(m) => m !== null && setSettings({ keepConnectedMin: Math.round(m) })}
            />
          )}
          <Button
            variant="secondary"
            disabled={!linked}
            onClick={() => void printerStore.disconnect().then(() => toast('Printer disconnected'))}
          >
            Disconnect now
          </Button>
        </div>
      </div>
    </Row>
  );
}
