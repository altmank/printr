import { useSyncExternalStore } from 'react';

/** A user-defined label roll ("My rolls"), for third-party media. Sizes in mm; dots = mm × 8. */
export interface CustomRoll {
  id: string;
  name: string;
  widthMm: number;
  lengthMm: number;
  /** Gap between labels on the liner. */
  gapMm: number;
  orientation: 'portrait' | 'landscape';
}

/** App preferences (device-local). Read anywhere with `useSettings()`, write with `setSettings()`. */
export interface Settings {
  units: 'mm' | 'dots';
  /** Default dither for imported images. */
  dither: 'atkinson' | 'floyd-steinberg' | 'ordered' | 'threshold';
  /** Date format used by "today" presets in quick print. Tokens as in core's date formatter. */
  dateFormat: 'DD MMM YYYY' | 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  snapping: boolean;
  showSafeMargin: boolean;
  /** Haptic feedback on print and snap (phone). */
  haptics: boolean;
  /** Saved custom label sizes, shown after the presets in every media picker. */
  rolls: CustomRoll[];
  /** Calibration nudge applied at print time, in dots (+x right, +y down the feed). */
  printOffset: { x: number; y: number };
  /** Desktop: allow an AI agent on this PC to connect over the loopback bridge. */
  agentLink: boolean;
  /** Minutes the printer link stays open when idle (after a job or a connect); null = always. Applied live by the printer store. */
  keepConnectedMin: number | null;
  /** Record every print in History (Settings › Print history). */
  printHistory: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  units: 'mm',
  dither: 'atkinson',
  dateFormat: 'DD MMM YYYY',
  snapping: true,
  showSafeMargin: true,
  haptics: true,
  rolls: [],
  printOffset: { x: 0, y: 0 },
  agentLink: false,
  keepConnectedMin: 5,
  printHistory: true,
};

/** Presets for "Keep printer connected" (minutes); anything else is shown as Custom. */
export const KEEP_CONNECTED_PRESETS = [1, 5, 30] as const;
/** Upper bound for a custom keep-connected time (one day). */
export const KEEP_CONNECTED_MAX_MIN = 1440;

/** Rolls pre-filled when the user taps "Custom…" (common third-party sizes). */
export const ROLL_SUGGESTIONS: readonly Omit<CustomRoll, 'id'>[] = [
  { name: '40 × 60', widthMm: 40, lengthMm: 60, gapMm: 2, orientation: 'portrait' },
  { name: '40 × 30', widthMm: 40, lengthMm: 30, gapMm: 2, orientation: 'landscape' },
  { name: '48 × 25', widthMm: 48, lengthMm: 25, gapMm: 2, orientation: 'landscape' },
];

export function addRoll(roll: Omit<CustomRoll, 'id'>): CustomRoll {
  const r: CustomRoll = { ...roll, id: `roll-${Date.now().toString(36)}` };
  setSettings({ rolls: [...current.rolls, r] });
  return r;
}

export function removeRoll(id: string): void {
  setSettings({ rolls: current.rolls.filter((r) => r.id !== id) });
}

const KEY = 'p1l.settings';
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let current: Settings = typeof localStorage === 'undefined' ? DEFAULT_SETTINGS : load();

export function getSettings(): Settings {
  return current;
}

export function setSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // storage full or blocked: keep the in-memory value
  }
  listeners.forEach((l) => l());
}

/** Settings changes outside React (e.g. the printer store's idle release). Returns unsubscribe. */
export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, () => DEFAULT_SETTINGS);
}
