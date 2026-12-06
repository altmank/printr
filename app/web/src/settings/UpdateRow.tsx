import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { AvailableUpdate, UpdatePlatform } from '@/platform/types';
import { printerStore } from '@/printer';
import { Button, toast } from '@/ui';
import { Row } from './rows';
import s from './Settings.module.css';

export type UpdatePhase =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'available'; update: AvailableUpdate }
  | { kind: 'installing'; update: AvailableUpdate; received: number; total: number | null }
  | { kind: 'handed-off'; update: AvailableUpdate }
  | { kind: 'error'; message: string; update?: AvailableUpdate };

/** User-facing text for an update failure. `code` comes from UpdateError; anything else is treated as a network failure. */
export function updateErrorText(err: unknown, kind: UpdatePlatform['installKind']): string {
  const code = (err as { code?: string } | null)?.code;
  const msg = String((err as { message?: string } | null)?.message ?? '');
  switch (code) {
    case 'permission-denied':
      return 'Allow PrintR to install updates, then tap Update again.';
    case 'verify-failed':
      return /different key/i.test(msg)
        ? 'This update can’t install over this copy of PrintR.'
        : 'The download didn’t pass its safety check, so nothing was installed. Try again later.';
    case 'io':
      return kind === 'system-installer' ? 'Couldn’t save the update. Free some space and try again.' : 'Couldn’t save the update. Try again.';
    default:
      return 'Couldn’t reach the update server. Check your connection and try again.';
  }
}

function pct(received: number, total: number | null) {
  return total ? `${Math.min(100, Math.round((received / total) * 100))}%` : `${(received / 1_048_576).toFixed(1)} MB`;
}

/** Settings › About: check for, download and install app updates (desktop restart, Android system installer). */
export function UpdateRow({ updates }: { updates: UpdatePlatform }) {
  const [phase, setPhase] = useState<UpdatePhase>({ kind: 'idle' });
  const android = updates.installKind === 'system-installer';

  async function check() {
    setPhase({ kind: 'checking' });
    try {
      const update = await updates.check();
      setPhase(update ? { kind: 'available', update } : { kind: 'current' });
    } catch (err) {
      setPhase({ kind: 'error', message: updateErrorText(err, updates.installKind) });
    }
  }

  async function install(update: AvailableUpdate) {
    if (printerStore.getSnapshot().state === 'printing') {
      toast('Wait for the print to finish, then update.');
      return;
    }
    setPhase({ kind: 'installing', update, received: 0, total: null });
    try {
      await update.install((received, total) => setPhase({ kind: 'installing', update, received, total }));
      setPhase({ kind: 'handed-off', update });
    } catch (err) {
      setPhase({ kind: 'error', update, message: updateErrorText(err, updates.installKind) });
    }
  }

  const hint = (() => {
    switch (phase.kind) {
      case 'checking':
        return 'Checking…';
      case 'current':
        return 'You have the latest version.';
      case 'available':
        return `Version ${phase.update.version} is ready.${android ? ' Android will ask you to confirm the update.' : ' PrintR restarts to finish.'}`;
      case 'installing':
        return `Downloading version ${phase.update.version}… ${pct(phase.received, phase.total)}`;
      case 'handed-off':
        return android ? 'Confirm the update in Android’s screen, then open PrintR again.' : 'Restarting…';
      case 'error':
        return phase.message;
      default:
        return `Version ${updates.currentVersion}`;
    }
  })();

  const target = phase.kind === 'available' || (phase.kind === 'error' && phase.update) ? (phase as { update: AvailableUpdate }).update : null;
  const busy = phase.kind === 'checking' || phase.kind === 'installing';

  return (
    <Row
      title="Updates"
      hint={
        <span role="status" aria-live="polite" className={phase.kind === 'error' ? s.warn : undefined}>
          {hint}
        </span>
      }
    >
      {target ? (
        <Button variant="primary" loading={busy} onClick={() => void install(target)}>
          {phase.kind === 'error' ? 'Try again' : 'Update'}
        </Button>
      ) : (
        phase.kind !== 'handed-off' && (
          <Button icon={<RefreshCw />} loading={busy} disabled={busy} onClick={() => void check()}>
            Check for updates
          </Button>
        )
      )}
    </Row>
  );
}
