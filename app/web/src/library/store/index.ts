/**
 * My labels store. Public API for the editor, the library screens and the agent host.
 * Import from '@/library/store'.
 */
import { labelStore } from './instance';

export type { LabelExport, PrintRecord, SavedLabel, StoreListener } from './types';
export { createLabelStore, isSavedId, newLabelId, blankTemplate, type LabelStore } from './store';
export { rollValues, isoDate } from './dates';
export { useFavorites, useLabel, useLabels, usePrints, useRecents, useStoreReady } from './hooks';
export { exportLabelsToFile, importFiles, importLabelsFromFile, pickAndImport, type ImportFile, type ImportReport } from './files';
export type { ImportSkip } from './importCheck';
export { labelStore };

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
