import type { PrinterDevice } from './types.ts';

/** Minimal Storage slice, so tests can pass a Map-backed fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DEVICES_KEY = 'p1l.printers.known';
const PERMISSION_KEY = 'p1l.printers.permissionGranted';
const MAX_KNOWN = 8;

/** Printers this app has connected to, last-used first, persisted in localStorage. */
export class KnownDevices {
  constructor(private readonly store: KeyValueStore) {}

  list(): PrinterDevice[] {
    try {
      const raw: unknown = JSON.parse(this.store.getItem(DEVICES_KEY) ?? '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(
        (d): d is PrinterDevice => typeof d?.id === 'string' && typeof d?.name === 'string',
      );
    } catch {
      return [];
    }
  }

  remember(device: PrinterDevice): void {
    const entry: PrinterDevice = { id: device.id, name: device.name };
    this.#save([entry, ...this.list().filter((d) => d.id !== device.id)].slice(0, MAX_KNOWN));
  }

  forget(deviceId: string): void {
    this.#save(this.list().filter((d) => d.id !== deviceId));
  }

  /** Android: whether BLE permissions were granted before, so a startup check can skip the prompt. */
  get permissionGranted(): boolean {
    return this.store.getItem(PERMISSION_KEY) === '1';
  }

  set permissionGranted(v: boolean) {
    this.store.setItem(PERMISSION_KEY, v ? '1' : '0');
  }

  #save(devices: PrinterDevice[]): void {
    this.store.setItem(DEVICES_KEY, JSON.stringify(devices));
  }
}
