import { PrinterError, type PrinterErrorCode } from '@p1l/core';
import { PlatformError, type BluetoothAvailability, type PlatformErrorCode } from '@/platform/types';
import type { ErrorAction, HumanError } from './types';

type Copy = Omit<HumanError, 'code'>;

const copy = (title: string, message: string, action?: ErrorAction): Copy =>
  action ? { title, message, action } : { title, message };

const PLATFORM_COPY: Record<PlatformErrorCode, Copy> = {
  'bluetooth-unavailable': copy('Bluetooth is off', 'Turn on Bluetooth, then try again.', 'turn-on-bluetooth'),
  'permission-denied': copy(
    'Bluetooth permission needed',
    'Allow this app to find nearby devices, so it can reach your printer.',
    'request-permission',
  ),
  'device-not-found': copy(
    'Printer not found',
    'Press the power button on the printer, then look again. It sleeps after a few minutes.',
    'scan',
  ),
  'connect-failed': copy(
    'Couldn’t connect',
    'Make sure the printer is on and close by, and that no other phone is connected to it.',
    'retry',
  ),
  disconnected: copy(
    'Printer disconnected',
    'The connection dropped. Keep the printer switched on and close by, then reconnect.',
    'reconnect',
  ),
  'write-failed': copy(
    'Couldn’t send the label',
    'The printer stopped listening while the label was being sent. Check that it is on, then try again.',
    'retry',
  ),
  timeout: copy(
    'The printer didn’t answer',
    'It may have gone to sleep. Press its power button, then try again.',
    'retry',
  ),
  io: copy(
    'Bluetooth problem',
    'Something went wrong talking to the printer. Try again, and if it keeps happening, turn Bluetooth off and on.',
    'retry',
  ),
};

const PRINTER_COPY: Record<PrinterErrorCode, Copy> = {
  'not-connected': copy('No printer connected', 'Connect your printer, then print again.', 'reconnect'),
  disconnected: PLATFORM_COPY.disconnected,
  timeout: copy(
    'Printer is stuck',
    'It has been busy for over 20 seconds. Check for a paper jam or an empty roll, then try again.',
    'retry',
  ),
  aborted: copy('Printing stopped', 'The rest of the job was cancelled.'),
  'bad-bitmap': copy(
    'This label can’t be printed',
    'The label image doesn’t fit the printer. Open the label again and check its size.',
  ),
  transport: copy(
    'Connection problem',
    'The app couldn’t talk to the printer. Check that it is on and close by, then try again.',
    'retry',
  ),
};

const UNKNOWN: Copy = copy(
  'Something went wrong',
  'Try again. If it keeps happening, switch the printer off and on.',
  'retry',
);

/** Any failure from the platform or core's Printer → words a person understands plus one fix. */
export function describeError(err: unknown): HumanError {
  if (err instanceof PrinterError) {
    // A transport failure wraps the platform's error, which says more.
    if (err.code === 'transport' && err.cause instanceof PlatformError) return describeError(err.cause);
    return { code: err.code, ...PRINTER_COPY[err.code] };
  }
  if (err instanceof PlatformError) return { code: err.code, ...PLATFORM_COPY[err.code] };
  return { code: 'unknown', ...UNKNOWN };
}

const AVAILABILITY_COPY: Record<Exclude<BluetoothAvailability, 'ready'>, HumanError> = {
  off: { code: 'bluetooth-off', ...copy('Bluetooth is off', 'Turn on Bluetooth to find and use your printer.', 'turn-on-bluetooth') },
  unauthorized: {
    code: 'bluetooth-unauthorized',
    ...copy(
      'Allow Bluetooth',
      'This app needs permission to find nearby devices, so it can reach your printer.',
      'request-permission',
    ),
  },
  unsupported: {
    code: 'bluetooth-unsupported',
    // Calm, not an error: design and library work in a plain browser; there is nothing to fix here.
    ...copy('Printing needs the PrintR app', 'Design and library work here. To print, use the desktop app or the Android app.'),
  },
};

/** Why the printer can't be used at all (the 'off' | 'unauthorized' | 'unsupported' states). */
export function describeAvailability(a: Exclude<BluetoothAvailability, 'ready'>): HumanError {
  return AVAILABILITY_COPY[a];
}
