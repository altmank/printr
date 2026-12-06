// Pure display helpers shared by PrinterChip, ConnectSheet and PrintProgress (tested in ui-printerText.test.ts).
import type { ErrorAction, PrinterSnapshot, PrinterState, PrintJob } from './types';

/**
 * Status dot colour. Green only with a live link: success = connected, busy = printing (green pulse).
 * pending = connecting/scanning (accent pulse), muted = ready (hollow: known printer, link asleep),
 * neutral = no link (disconnected, offline, Bluetooth off…; calm grey, never danger), danger = needs attention.
 */
export type DotTone = 'success' | 'busy' | 'pending' | 'muted' | 'danger' | 'neutral';

export function dotTone(state: PrinterState, hasError: boolean): DotTone {
  if (state === 'offline') return 'neutral';
  if (state === 'error' || hasError) return 'danger';
  if (state === 'connected') return 'success';
  if (state === 'printing') return 'busy';
  if (state === 'ready') return 'muted';
  if (state === 'connecting' || state === 'scanning') return 'pending';
  return 'neutral';
}

const STATE_WORDS: Record<PrinterState, string> = {
  unsupported: 'No printing here',
  off: 'Bluetooth is off',
  unauthorized: 'Bluetooth not allowed',
  disconnected: 'Not connected',
  ready: 'Ready',
  offline: 'Offline',
  scanning: 'Looking for printers',
  connecting: 'Connecting',
  connected: 'Connected',
  printing: 'Printing',
  error: 'Needs attention',
};

export function stateWords(state: PrinterState): string {
  return STATE_WORDS[state];
}

export const OFFLINE_HINT = 'Switch the printer on. It reconnects by itself.';

type ChipInput = Pick<PrinterSnapshot, 'state' | 'device' | 'job' | 'battery' | 'lastError'> & Partial<Pick<PrinterSnapshot, 'releaseAt'>>;

/** Idle connection countdown: "4 min", "<1 min", or null (not counting down: busy, not connected, or Always). */
export function releaseIn({ state, releaseAt }: Pick<PrinterSnapshot, 'state'> & Partial<Pick<PrinterSnapshot, 'releaseAt'>>, now: number): string | null {
  if (state !== 'connected' || releaseAt == null) return null;
  const ms = releaseAt - now;
  return ms < 60_000 ? '<1 min' : `${Math.ceil(ms / 60_000)} min`;
}

/** Connected card hint: how long the idle link stays up. null when not connected. */
export function keepAliveText(snap: Pick<PrinterSnapshot, 'state' | 'releaseAt'>, now: number): string | null {
  if (snap.state !== 'connected') return null;
  const left = releaseIn(snap, now);
  if (left == null) return 'Stays connected';
  return left === '<1 min' ? 'Disconnects in under a minute' : `Stays connected for ${left.replace(' min', ' more min')}`;
}

const isActive = (job: PrintJob | null): boolean => job != null && (job.status === 'queued' || job.status === 'running');

/**
 * The state the chip shows. The silent reconnect for a print (ready → connecting → connected → printing) shows no
 * accent flash: a connect while a job waits reads as connected. Printing still pulses.
 */
export function chipState({ state, device, job }: Pick<PrinterSnapshot, 'state' | 'device' | 'job'>): PrinterState {
  if (state === 'connecting' && device && isActive(job)) return 'connected';
  return state;
}

/** Visible chip text: the job while printing, else the device name (+ idle countdown), else a short state. */
export function chipLabel(snap: ChipInput, now: number): string {
  const state = chipState(snap);
  const { device, job } = snap;
  if (state === 'printing' && job && job.status === 'running') return `Printing ${currentLabel(job)} of ${job.total}`;
  if (state === 'offline') return 'Printer offline';
  if (device) {
    const left = releaseIn(snap, now);
    return left ? `${device.name} · ${left}` : device.name;
  }
  if (state === 'scanning') return 'Scanning…';
  if (state === 'connecting') return 'Connecting…';
  if (state === 'off') return 'Bluetooth off';
  if (state === 'unauthorized') return 'Allow Bluetooth';
  if (state === 'unsupported') return 'No printing here';
  return 'No printer';
}

export const UNSUPPORTED_HINT = 'Printing needs the PrintR app. Design and library work here.';

/** Desktop tooltip. */
export function chipTooltip(snap: ChipInput, now: number): string {
  const state = chipState(snap);
  if (state === 'offline') return OFFLINE_HINT;
  if (state === 'unsupported') return UNSUPPORTED_HINT;
  if (snap.lastError) return snap.lastError.title;
  if (state === 'ready' && snap.device) return `${snap.device.name}: ready, connects when you print`;
  if (state === 'connected' && snap.device) {
    const left = releaseIn(snap, now);
    return `${snap.device.name}: connected${left ? `, stays connected for ${left}` : ''}`;
  }
  return snap.device ? `${snap.device.name}: ${stateWords(state)}` : stateWords(state);
}

/** Full spoken state for the chip (the compact phone chip shows no text). */
export function chipAriaLabel(snap: ChipInput, now: number): string {
  const state = chipState(snap);
  const { device, job } = snap;
  const parts = [device ? `Printer ${device.name}` : 'Printer'];
  parts.push(state === 'printing' && job?.status === 'running' ? `printing ${currentLabel(job)} of ${job.total}` : stateWords(state).toLowerCase());
  const left = releaseIn(snap, now);
  if (left) parts.push(`stays connected for ${left === '<1 min' ? 'less than a minute' : left.replace('min', 'minutes')}`);
  if (state === 'offline') parts.push(OFFLINE_HINT);
  else if (state === 'unsupported') parts.push(UNSUPPORTED_HINT);
  else if (snap.lastError) parts.push(snap.lastError.title);
  if (snap.battery != null) parts.push(`battery ${Math.round(snap.battery)} percent${isBatteryLow(snap.battery) ? ', low' : ''}`);
  return parts.join(', ');
}

/** Status line on the connect sheet's device card. */
export function cardStatus({ state, job }: Pick<PrinterSnapshot, 'state' | 'job'>): string {
  if (state === 'printing' && job) return jobHeadline(job, state);
  if (state === 'ready') return 'Ready, connects when you print';
  if (state === 'connecting') return 'Connecting…';
  return stateWords(state);
}

export function isBatteryLow(battery: number): boolean {
  return battery < 20;
}

/** 4 bars: ≥ -60 dBm, ≥ -70, ≥ -80, else 1. */
export function signalLevel(rssi: number): 1 | 2 | 3 | 4 {
  if (rssi >= -60) return 4;
  if (rssi >= -70) return 3;
  if (rssi >= -80) return 2;
  return 1;
}

export const SIGNAL_WORDS = { 1: 'Weak', 2: 'Fair', 3: 'Good', 4: 'Strong' } as const;

/** Button text for an error's suggested fix; null = no button (nothing the app can do). */
export const ACTION_LABEL: Record<ErrorAction, string | null> = {
  retry: 'Try again',
  reconnect: 'Reconnect',
  scan: 'Scan again',
  'request-permission': 'Allow Bluetooth',
  'open-settings': 'Open settings',
  'turn-on-bluetooth': 'Turn on Bluetooth',
  'switch-browser': null,
};

export interface Problem {
  readonly kind: 'off' | 'unauthorized' | 'error';
  readonly title: string;
  readonly message: string;
  readonly action?: ErrorAction;
  /** The store's lastError can be dismissed; availability states can't. */
  readonly dismissible: boolean;
}

/**
 * The one problem the connect sheet leads with, or null when the printer can be used. Offline is not a problem, and
 * neither is 'unsupported' (a plain browser: the sheet shows a calm note, design and library still work).
 */
export function currentProblem({ state, lastError }: Pick<PrinterSnapshot, 'state' | 'lastError'>): Problem | null {
  if (state === 'offline' || state === 'unsupported') return null;
  if (lastError) {
    const kind = state === 'off' || state === 'unauthorized' ? state : 'error';
    return { kind, title: lastError.title, message: lastError.message, ...(lastError.action ? { action: lastError.action } : {}), dismissible: kind === 'error' };
  }
  if (state === 'off') {
    return { kind: 'off', title: 'Bluetooth is off', message: 'Turn on Bluetooth to find and connect your printer.', action: 'turn-on-bluetooth', dismissible: false };
  }
  if (state === 'unauthorized') {
    return {
      kind: 'unauthorized',
      title: 'Bluetooth permission needed',
      message: 'Allow nearby devices so the app can find your printer. Nothing else is shared.',
      action: 'request-permission',
      dismissible: false,
    };
  }
  return null;
}

/** 1-based label being printed now. */
export function currentLabel(job: PrintJob): number {
  return Math.min(job.done + 1, job.total);
}

export function printedLabels(n: number): string {
  return `Printed ${n} ${n === 1 ? 'label' : 'labels'}`;
}

/** Determinate progress 0–1: (done + current label's progress) / total. */
export function jobFraction(job: PrintJob): number {
  if (job.status === 'done') return 1;
  if (job.total <= 0) return 0;
  const partial = job.status === 'running' ? job.labelProgress : 0;
  return Math.min(1, Math.max(0, (job.done + partial) / job.total));
}

/** Headline for a job, given the printer state (a queued job waits for a connection). */
export function jobHeadline(job: PrintJob, state: PrinterState, deviceName?: string): string {
  switch (job.status) {
    case 'queued':
      if (state === 'connected' || state === 'printing' || state === 'ready') return 'Starting…';
      if (state === 'connecting') return 'Connecting to printer…';
      if (state === 'offline' && deviceName) return `Waiting for ${deviceName}…`;
      return 'Waiting for printer…';
    case 'running':
      return `Printing ${currentLabel(job)} of ${job.total}`;
    case 'done':
      return printedLabels(job.done);
    case 'failed':
      return job.error?.title ?? 'Print failed';
    case 'cancelled':
      return job.done > 0 ? `Cancelled after ${job.done} of ${job.total}` : 'Print cancelled';
  }
}

/** A queued job that needs the user to connect (or switch on) a printer first. 'ready' reconnects by itself. */
export function isWaitingForPrinter(job: PrintJob, state: PrinterState): boolean {
  return job.status === 'queued' && state !== 'connected' && state !== 'printing' && state !== 'connecting' && state !== 'ready';
}
