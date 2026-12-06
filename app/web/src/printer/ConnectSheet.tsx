import {
  BluetoothOff, BluetoothSearching, Ellipsis, LoaderCircle, MonitorSmartphone, Power, Printer, Radio, RefreshCw, ShieldAlert,
  Trash2, TriangleAlert, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { routes } from '@/app/routes';
import type { PrinterDevice } from '@/platform';
import { Button, cx, EmptyState, IconButton, Menu, Sheet } from '@/ui';
import s from './ConnectSheet.module.css';
import { describeAvailability } from './errors';
import { usePrinter } from './store';
import type { UsePrinter } from './types';
import { BatteryGlyph } from './ui-BatteryGlyph';
import { ACTION_LABEL, cardStatus, currentProblem, dotTone, keepAliveText, type Problem } from './ui-printerText';
import { SignalBars } from './ui-SignalBars';
import { StatusDot } from './ui-StatusDot';
import { useNow } from './ui-useNow';

export interface ConnectSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Store actions report failures through `lastError`; a rejected promise needs no extra handling here. */
function settle(p: Promise<void>): Promise<void> {
  return p.catch(() => {});
}

/** Runs an async action and exposes its pending state for a button spinner. */
function usePending(): [boolean, (run: () => Promise<void>) => void] {
  const [pending, setPending] = useState(false);
  const start = (run: () => Promise<void>) => {
    setPending(true);
    void settle(run()).finally(() => setPending(false));
  };
  return [pending, start];
}

export function ConnectSheet({ open, onOpenChange }: ConnectSheetProps) {
  const p = usePrinter();
  const problem = currentProblem(p);
  const blocked = problem != null && problem.kind !== 'error';
  // A plain browser: no printing here, but design and library work. A calm note, never an error.
  const unsupported = p.state === 'unsupported';
  // 'ready': a known printer that reconnects by itself when you print, so it reads like connected.
  const live = p.state === 'connected' || p.state === 'printing' || p.state === 'ready';
  const offline = p.state === 'offline' && p.device != null;
  const connectingId = p.state === 'connecting' ? (p.device?.id ?? null) : null;
  const foundIds = new Set(p.found.map((d) => d.id));
  const known = p.known.filter((d) => !foundIds.has(d.id) && !((live || offline) && d.id === p.device?.id));
  const listed = connectingId != null && (foundIds.has(connectingId) || known.some((d) => d.id === connectingId));
  const cardDevice = live || (connectingId != null && !listed) ? p.device : null;

  // Scan as soon as the sheet opens, once per opening.
  const autoScanned = useRef(false);
  const { scan, state, found } = p;
  useEffect(() => {
    if (!open) {
      autoScanned.current = false;
      return;
    }
    if (autoScanned.current || state !== 'disconnected' || found.length > 0) return;
    autoScanned.current = true;
    scan();
  }, [open, state, found.length, scan]);

  const handleOpenChange = (next: boolean) => {
    if (!next && p.state === 'scanning') p.stopScan();
    onOpenChange(next);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange} title="Printer" width={440}>
      <div className={s.stack}>
        {unsupported && <UnsupportedNote />}
        {problem && <ProblemPanel problem={problem} printer={p} />}
        {!blocked && !unsupported && (
          <>
            {cardDevice && <DeviceCard device={cardDevice} printer={p} onLeave={() => onOpenChange(false)} />}
            {offline && p.device && <OfflinePanel device={p.device} printer={p} />}
            {!live && !offline && <ScanSection printer={p} connectingId={connectingId} offersScan={problem?.action === 'scan'} />}
            {known.length > 0 && <KnownSection devices={known} printer={p} connectingId={connectingId} />}
          </>
        )}
        {!unsupported && <Tips />}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- problem

function UnsupportedNote() {
  const { title, message } = describeAvailability('unsupported');
  return (
    <section className={s.calm} aria-labelledby="printer-unsupported">
      <span className={s.calmIcon} aria-hidden>
        <MonitorSmartphone />
      </span>
      <div className={s.calmBody}>
        <p id="printer-unsupported" className={s.calmTitle}>
          {title}
        </p>
        <p className={s.calmText}>{message}</p>
      </div>
    </section>
  );
}

const PROBLEM_ICON: Record<Problem['kind'], ReactNode> = {
  off: <BluetoothOff />,
  unauthorized: <ShieldAlert />,
  error: <TriangleAlert />,
};

function ProblemPanel({ problem, printer }: { problem: Problem; printer: UsePrinter }) {
  const [pending, start] = usePending();
  const actionLabel = problem.action ? ACTION_LABEL[problem.action] : null;
  return (
    <div className={cx(s.problem, problem.kind === 'error' ? s.problemDanger : s.problemWarning)} role="alert">
      <span className={s.problemIcon} aria-hidden>
        {PROBLEM_ICON[problem.kind]}
      </span>
      <div className={s.problemBody}>
        <p className={s.problemTitle}>{problem.title}</p>
        <p className={s.problemText}>{problem.message}</p>
        {problem.action && actionLabel && (
          <div className={s.problemActions}>
            <Button
              variant="primary"
              loading={pending}
              onClick={() => {
                const action = problem.action;
                if (action) start(() => printer.runAction(action));
              }}
            >
              {actionLabel}
            </Button>
          </div>
        )}
      </div>
      {problem.dismissible && (
        <IconButton className={s.problemDismiss} label="Dismiss" icon={<X />} size="sm" onClick={printer.clearError} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- connected device

/** `onLeave`: close the sheet before following the Settings link. */
function DeviceCard({ device, printer, onLeave }: { device: PrinterDevice; printer: UsePrinter; onLeave: () => void }) {
  const [pending, start] = usePending();
  const connecting = printer.state === 'connecting';
  const now = useNow(printer.state === 'connected' ? printer.releaseAt : null);
  const keepAlive = keepAliveText(printer, now);
  return (
    <section className={s.card} aria-label="Current printer">
      <span className={s.cardIcon} aria-hidden>
        <Printer />
      </span>
      <div className={s.cardText}>
        <p className={s.cardName}>{device.name}</p>
        <p className={s.cardStatus}>
          <StatusDot tone={dotTone(printer.state, false)} />
          <span aria-live="polite">{cardStatus(printer)}</span>
        </p>
        {keepAlive && (
          <p className={s.cardKeep}>
            <span>{keepAlive}</span>
            <a className={s.cardLink} href={`#${routes.settings}`} onClick={onLeave}>
              Change in Settings
            </a>
          </p>
        )}
        {(printer.battery != null || device.rssi != null) && (
          <p className={s.cardMeta}>
            {printer.battery != null && <BatteryGlyph level={printer.battery} />}
            {device.rssi != null && <SignalBars rssi={device.rssi} />}
          </p>
        )}
      </div>
      <span className={s.cardActions}>
        {printer.state === 'ready' ? (
          // The link is already asleep, so Disconnect would do nothing: forgetting is the one useful action.
          <Button className={s.forget} loading={pending} onClick={() => start(() => printer.forget(device.id))}>
            Forget printer
          </Button>
        ) : (
          <>
            <Button loading={pending} onClick={() => start(printer.disconnect)}>
              {connecting ? 'Cancel' : 'Disconnect'}
            </Button>
            {!connecting && <ForgetMenu device={device} printer={printer} disabled={printer.state === 'printing'} />}
          </>
        )}
      </span>
    </section>
  );
}

function ForgetMenu({ device, printer, disabled }: { device: PrinterDevice; printer: UsePrinter; disabled?: boolean }) {
  return (
    <Menu
      trigger={<IconButton label={`More for ${device.name}`} icon={<Ellipsis />} noTooltip disabled={disabled} />}
      items={[{ label: 'Forget printer', icon: <Trash2 />, danger: true, onSelect: () => void settle(printer.forget(device.id)) }]}
    />
  );
}

// ---------------------------------------------------------------- offline (calm, not an error)

function OfflinePanel({ device, printer }: { device: PrinterDevice; printer: UsePrinter }) {
  return (
    <section className={s.calm} aria-labelledby="printer-offline">
      <span className={s.calmIcon} aria-hidden>
        <Power />
      </span>
      <div className={s.calmBody}>
        <p id="printer-offline" className={s.calmTitle}>
          {device.name} is offline
        </p>
        <p className={s.calmText}>Switch it on and keep it close; it reconnects by itself.</p>
        <div className={s.offlineActions}>
          <Button onClick={() => void settle(printer.connect(device))}>Try now</Button>
          <Button variant="ghost" onClick={printer.scan}>
            Choose another printer
          </Button>
        </div>
      </div>
      <ForgetMenu device={device} printer={printer} />
    </section>
  );
}

// ---------------------------------------------------------------- scan (desktop app and Android)

/** `offersScan`: the error panel above already has a Scan button, so the header doesn't repeat it. */
function ScanSection({ printer, connectingId, offersScan }: { printer: UsePrinter; connectingId: string | null; offersScan: boolean }) {
  const scanning = printer.state === 'scanning';
  const connecting = connectingId != null;
  const empty = !scanning && printer.found.length === 0;
  return (
    <section className={s.section} aria-labelledby="printer-nearby">
      <div className={s.sectionHead}>
        <h3 id="printer-nearby" className={s.sectionTitle}>
          Nearby printers
        </h3>
        {scanning ? (
          <Button variant="ghost" size="sm" onClick={printer.stopScan}>
            Stop
          </Button>
        ) : (
          !empty &&
          !offersScan && (
            <Button variant="ghost" size="sm" icon={<RefreshCw />} disabled={connecting} onClick={printer.scan}>
              Scan again
            </Button>
          )
        )}
      </div>

      {empty ? (
        <EmptyState
          icon={<BluetoothSearching />}
          title="No printers found"
          action={
            <Button variant="primary" icon={<RefreshCw />} disabled={connecting} onClick={printer.scan}>
              Scan again
            </Button>
          }
        >
          Wake the printer with its power button, keep it within a few metres, then scan again.
        </EmptyState>
      ) : (
        <ul className={s.list}>
          {printer.found.map((d) => (
            <li key={d.id}>
              <DeviceRow
                device={d}
                connecting={connectingId === d.id}
                disabled={connecting && connectingId !== d.id}
                onConnect={() => void settle(printer.connect(d))}
              />
            </li>
          ))}
          {scanning && (
            <li className={s.scanningRow} aria-live="polite">
              <LoaderCircle className={s.spin} aria-hidden />
              <div className={s.rowText}>
                <span className={s.rowName}>Looking for printers…</span>
                <span className={s.rowSub}>Keep the printer switched on.</span>
              </div>
              <span className={s.sweep} aria-hidden />
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function DeviceRow({ device, connecting, disabled, onConnect }: { device: PrinterDevice; connecting: boolean; disabled: boolean; onConnect: () => void }) {
  return (
    <button
      type="button"
      className={cx(s.row, connecting && s.rowActive)}
      disabled={disabled || connecting}
      aria-busy={connecting || undefined}
      aria-label={connecting ? `Connecting to ${device.name}` : `Connect to ${device.name}`}
      onClick={onConnect}
    >
      <span className={s.rowIcon} aria-hidden>
        <Printer />
      </span>
      <span className={s.rowText}>
        <span className={s.rowName}>{device.name}</span>
        <span className={s.rowSub}>{connecting ? 'Connecting…' : 'Tap to connect'}</span>
      </span>
      <span className={s.rowEnd}>
        {connecting ? <LoaderCircle className={s.spin} aria-hidden /> : device.rssi != null && <SignalBars rssi={device.rssi} />}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- known devices

function KnownSection({ devices, printer, connectingId }: { devices: readonly PrinterDevice[]; printer: UsePrinter; connectingId: string | null }) {
  const busy = connectingId != null || printer.state === 'printing';
  return (
    <section className={s.section} aria-labelledby="printer-known">
      <div className={s.sectionHead}>
        <h3 id="printer-known" className={s.sectionTitle}>
          Recent printers
        </h3>
      </div>
      <ul className={s.list}>
        {devices.map((d) => {
          const connecting = connectingId === d.id;
          return (
            <li key={d.id} className={cx(s.knownRow, connecting && s.rowActive)}>
              <span className={s.rowIcon} aria-hidden>
                <Printer />
              </span>
              <span className={s.rowText}>
                <span className={s.rowName}>{d.name}</span>
                <span className={s.rowSub}>{connecting ? 'Connecting…' : 'Used before'}</span>
              </span>
              <span className={s.rowEnd}>
                <Button size="sm" loading={connecting} disabled={busy} onClick={() => void settle(printer.connect(d))}>
                  Reconnect
                </Button>
                <ForgetMenu device={d} printer={printer} disabled={connecting} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- tips

function Tips() {
  return (
    <ul className={s.tips} aria-label="Tips">
      <li>
        <Power aria-hidden />
        Press the power button. The printer sleeps after a while.
      </li>
      <li>
        <Radio aria-hidden />
        No pairing needed. Keep it within a few metres.
      </li>
    </ul>
  );
}
