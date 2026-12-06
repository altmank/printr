import { useLayoutEffect, useState } from 'react';
import { PlatformError, type PrinterDevice } from '@/platform';
import { Button, toast } from '@/ui';
import { ConnectSheet } from '../ConnectSheet';
import { describeError } from '../errors';
import { enableMockPrinter, type MockPrinterOptions } from '../mock';
import { PrinterChip, PrinterChipView } from '../PrinterChip';
import { PrintProgress } from '../PrintProgress';
import { __devSetPrinterSnapshot } from '../store';
import type { PrinterSnapshot, PrintJob } from '../types';
import s from './PrinterLab.module.css';

/**
 * Dev screenshot page, `#/dev/printer/<scene>`. Each scene starts the mock printer and freezes one snapshot on top of
 * it (actions still reach the mock, never a real printer), then opens the ConnectSheet or the PrintProgress sheet.
 * Using a control in a sheet thaws the scene and hands over to the live mock.
 * `chips` shows every chip state, desktop and compact.
 */
const A: PrinterDevice = { id: 'mock:3A1F', name: 'P1L-3A1F', rssi: -58 };
const B: PrinterDevice = { id: 'mock:90C2', name: 'P1L-90C2', rssi: -74 };
const C: PrinterDevice = { id: 'mock:C7E4', name: 'P1L-C7E4', rssi: -87 };
const KNOWN: PrinterDevice = { id: 'mock:7E10', name: 'P1L-7E10' };

const job = (over: Partial<PrintJob>): PrintJob => ({ id: 1, total: 10, done: 2, labelProgress: 0.55, status: 'running', ...over });

type Frozen = Omit<PrinterSnapshot, 'mock'>;
const IDLE: Frozen = { state: 'disconnected', device: null, battery: null, lastError: null, found: [], known: [], job: null, releaseAt: null };

interface Scene {
  readonly mock: MockPrinterOptions;
  readonly snap: Frozen;
  /** Which sheet opens: the connect sheet or the print progress sheet. */
  readonly sheet: 'connect' | 'progress';
  /** Idle release countdown from the moment the scene opens (sets `releaseAt`). */
  readonly releaseInMs?: number;
}

/** The scene's snapshot, with `releaseAt` counted from now. */
const freeze = ({ snap, releaseInMs }: Scene, now: number): Frozen => ({ ...snap, releaseAt: releaseInMs == null ? null : now + releaseInMs });

const connect = (mock: MockPrinterOptions, snap: Partial<Frozen>, releaseInMs?: number): Scene => ({
  mock,
  sheet: 'connect',
  snap: { ...IDLE, ...snap },
  ...(releaseInMs != null ? { releaseInMs } : {}),
});
const progress = (snap: Partial<Frozen>): Scene => ({ mock: { scenario: 'happy' }, sheet: 'progress', snap: { ...IDLE, device: A, known: [A], ...snap } });

const SCENES = {
  disconnected: connect({}, { known: [KNOWN] }),
  scanning: connect({}, { state: 'scanning', found: [A, B] }),
  connecting: connect({}, { state: 'connecting', device: B, found: [A, B, C] }),
  connected: connect({}, { state: 'connected', device: A, battery: 64, known: [A, KNOWN] }, 4 * 60_000),
  'connected-always': connect({}, { state: 'connected', device: A, battery: 64, known: [A, KNOWN] }),
  ready: connect({}, { state: 'ready', device: A, battery: 64, known: [A, KNOWN] }),
  offline: connect({ scenario: 'known-offline' }, { state: 'offline', device: A, known: [A, KNOWN] }),
  'low-battery': connect({ scenario: 'low-battery' }, { state: 'connected', device: A, battery: 12, known: [A] }, 50_000),
  off: connect({ scenario: 'off' }, { state: 'off' }),
  unauthorized: connect({ scenario: 'unauthorized' }, { state: 'unauthorized' }),
  unsupported: connect({ scenario: 'unsupported' }, { state: 'unsupported' }),
  error: connect(
    { scenario: 'connect-fails' },
    { state: 'error', found: [A, B], lastError: describeError(new PlatformError('io', 'mock: Bluetooth stack error')) },
  ),
  printing: progress({ state: 'printing', battery: 64, job: job({}) }),
  waiting: progress({ state: 'offline', job: job({ status: 'queued', done: 0, labelProgress: 0 }) }),
  done: progress({ state: 'ready', battery: 64, job: job({ status: 'done', done: 10, labelProgress: 0 }) }),
  failed: progress({
    state: 'connected',
    battery: 64,
    job: job({ status: 'failed', done: 4, labelProgress: 0, error: describeError(new PlatformError('write-failed', 'mock: write failed')) }),
  }),
} satisfies Record<string, Scene>;

type SceneName = keyof typeof SCENES | 'chips';
const NAMES: readonly SceneName[] = [...(Object.keys(SCENES) as (keyof typeof SCENES)[]), 'chips'];

export function PrinterLab({ scene }: { scene?: string | undefined }) {
  const current: SceneName = NAMES.find((n) => n === scene) ?? 'disconnected';
  const config = current === 'chips' ? null : SCENES[current];
  const [open, setOpen] = useState(true);

  useLayoutEffect(() => {
    setOpen(config != null); // chips: the sheet opens on a chip click
    enableMockPrinter(config?.mock ?? {});
    if (!config) return;
    __devSetPrinterSnapshot(freeze(config, Date.now()));
    // The scene is frozen until you use a control in a sheet; then the live mock takes over, so every button does
    // what it would in the app (Disconnect, Scan, Cancel…) instead of being held by the frozen snapshot.
    const thaw = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('[role=dialog] :is(button, a[href]), [role=menuitem]')) {
        queueMicrotask(() => __devSetPrinterSnapshot(null));
      }
    };
    document.addEventListener('click', thaw);
    return () => {
      document.removeEventListener('click', thaw);
      __devSetPrinterSnapshot(null);
    };
  }, [config]);
  const retry = () => toast('Lab: Retry would queue the labels again (no real print).');

  return (
    <div className={s.page}>
      <header className={s.topbar}>
        <span className={s.brand}>P1L Labels</span>
        <span className={s.scene}>{current}</span>
        <span className={s.spacer} />
        <PrinterChip />
      </header>

      <nav className={s.nav} aria-label="Scenes">
        {NAMES.map((n) => (
          <a key={n} href={`#/dev/printer/${n}`} aria-current={n === current ? 'page' : undefined} className={s.link}>
            {n}
          </a>
        ))}
      </nav>

      {config ? (
        <div className={s.body}>
          <Button variant="primary" onClick={() => setOpen(true)}>
            Open {config.sheet === 'connect' ? 'connect sheet' : 'print progress'}
          </Button>
          {config.sheet === 'progress' && (
            <div className={s.inline}>
              <PrintProgress onRetry={retry} />
            </div>
          )}
        </div>
      ) : (
        <ChipGrid onOpen={() => setOpen(true)} />
      )}

      {(config == null || config.sheet === 'connect') && <ConnectSheet open={open} onOpenChange={setOpen} />}
      {config?.sheet === 'progress' && open && <PrintProgress variant="sheet" onRetry={retry} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Every scene's chip, desktop and compact. Clicking one opens the (live mock) connect sheet. */
function ChipGrid({ onOpen }: { onOpen: () => void }) {
  const rows = Object.entries(SCENES);
  const [now] = useState(() => Date.now());
  return (
    <div className={s.grid} role="table" aria-label="Chip states">
      <div className={s.gridHead} role="row">
        <span role="columnheader">Scene</span>
        <span role="columnheader">Desktop</span>
        <span role="columnheader">Compact</span>
      </div>
      {rows.map(([name, scene]) => (
        <div key={name} className={s.gridRow} role="row">
          <span className={s.gridName} role="cell">
            {name}
          </span>
          <span role="cell">
            <PrinterChipView snapshot={freeze(scene, now)} compact={false} onClick={onOpen} />
          </span>
          <span role="cell">
            <PrinterChipView snapshot={freeze(scene, now)} compact onClick={onOpen} />
          </span>
        </div>
      ))}
    </div>
  );
}
