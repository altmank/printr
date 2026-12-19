/**
 * My labels store. Public API for the editor, the library screens and the agent host.
 * Import from '@/library/store'.
 */
import { labelStore, presetStore, printHistory } from './instance';

export type { LabelExport, PrintRecord, SavedLabel, StoreListener } from './types';
export { createLabelStore, isSavedId, newLabelId, blankTemplate, type LabelStore } from './store';
export { rollValues, isoDate } from './dates';
export {
  useAllPresets, useFavorites, useHistory, useLabel, useLabels, usePresets, usePrints, usePrintStats, useRecents, useStoreReady,
} from './hooks';
export { createPrintHistory, HISTORY_CAP, type HistoryEntry, type HistoryInput, type HistoryStock, type PrintHistory, type PrintStats } from './history';
export { cleanPresetName, createPresetStore, PRESET_NAME_MAX, type Preset, type PresetStore } from './presets';
export { exportLabelsToFile, importFiles, importLabelsFromFile, pickAndImport, type ImportFile, type ImportReport } from './files';
export type { ImportSkip } from './importCheck';
export { labelStore, presetStore, printHistory };

export const listLabels = labelStore.listLabels;
export const getLabel = labelStore.getLabel;
export const putLabel = labelStore.putLabel;
export const saveTemplate = labelStore.saveTemplate;
export const deleteLabel = labelStore.deleteLabel;
export const duplicateTemplate = labelStore.duplicateTemplate;
export const createBlank = labelStore.createBlank;
export const setFavorite = labelStore.setFavorite;
export const recordPrint = labelStore.recordPrint;
export const lastValues = labelStore.lastValues;
export const resolveTemplate = labelStore.resolveTemplate;
export const isFavorite = labelStore.isFavorite;
export const subscribe = labelStore.subscribe;
