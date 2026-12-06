import type { Transport } from '@p1l/core';

/** A transport that knows the charge in percent. Only the dev mock does (`mock.ts`). */
export interface ReportsBattery {
  readonly batteryPercent: number;
}

/**
 * Battery 0–100 for the UI, or null when unknown. The one place that turns printer data into a percentage.
 * The real P1L reports a raw byte (status byte 4, core's `PrinterStatus.level`) that dips while printing, but its
 * scale isn't known yet, so real printers give null. Decode `level` here once it is.
 */
export function readBattery(transport: Transport): number | null {
  return 'batteryPercent' in transport && typeof transport.batteryPercent === 'number' ? transport.batteryPercent : null;
}
