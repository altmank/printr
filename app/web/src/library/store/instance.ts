import { getSettings } from '@/app/settings';
import { createPrintHistory } from './history';
import { createPresetStore } from './presets';
import { createLabelStore } from './store';

/** The app-wide store (IndexedDB in the browser). */
export const labelStore = createLabelStore();

/** Every print, newest first (Settings › Keep print history turns recording off). */
export const printHistory = createPrintHistory({ enabled: () => getSettings().printHistory });

/** Named value sets per template. */
export const presetStore = createPresetStore();
