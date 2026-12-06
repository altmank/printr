import type { FieldValues, Template } from '@p1l/core';

/** A label the user owns ("My labels"): a core Template plus library metadata. `template.id === id`. */
export interface SavedLabel {
  /** Core LibraryId under `my/`, e.g. `my/k3f9x2a`. */
  readonly id: string;
  readonly template: Template;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly favorite: boolean;
  readonly lastPrintedAt?: number;
  /** Field values of the last print, so quick print pre-fills them. */
  readonly lastValues?: FieldValues;
  /** The bundled template it was duplicated from. */
  readonly sourceTemplateId?: string;
  /** Grouping for where a label came from, e.g. `agent` for labels the assistant made. Kept through import/export. */
  readonly collection?: string;
}

/** Print history of a bundled template (bundled docs are read-only, so their history lives beside them). */
export interface PrintRecord {
  /** Template id (bundled or saved). */
  readonly id: string;
  readonly lastPrintedAt: number;
  readonly lastValues: FieldValues;
  readonly favorite?: boolean;
}

/** The JSON file written by export and read by import. */
export interface LabelExport {
  readonly schema: 'p1l-labels/1';
  readonly exportedAt: string;
  readonly labels: readonly SavedLabel[];
}

/** `null` = many labels changed (import, first load). */
export type StoreListener = (id: string | null) => void;
