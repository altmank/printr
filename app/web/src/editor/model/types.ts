import type { Element, FieldValues, Template, TextReport } from '@p1l/core';
import type { InkMap } from './geometry';

/** Tools in the rail. `image`, `icon` and `qr` open a picker / insert directly; the rest draw on the canvas. */
export type Tool = 'select' | 'text' | 'rect' | 'ellipse' | 'line' | 'image' | 'icon' | 'qr' | 'zone';

/** Viewport: `zoom` = screen px per dot; `panX/panY` = screen offset (px) of the label's top-left in the canvas well. */
export interface View {
  zoom: number;
  panX: number;
  panY: number;
}

/** What the last preview render reported (derived from the doc; never in undo history). */
export interface RenderReport {
  /** Layout ids of text that did not fit its box (component children are `inst/child`). */
  readonly overflow: readonly string[];
  /** Per text element, what was really drawn (size used, lines, ink bounds). Empty when core cannot draw. */
  readonly text: ReadonlyMap<string, TextReport>;
  /** Layout id → why the renderer could not draw it (QR too long, icon or image that did not load, bad barcode). */
  readonly problems: ReadonlyMap<string, string>;
  /** Where each text element's ink sits inside its box, relative to the box (so it follows moves until the next render). */
  readonly ink: InkMap;
  /** Edge-to-edge solid black print rows (label dots, y1 exclusive) that may make vinyl labels stick at the head. */
  readonly stick: readonly { readonly y0: number; readonly y1: number }[];
}

export const EMPTY_REPORT: RenderReport = { overflow: [], text: new Map(), ink: new Map(), problems: new Map(), stick: [] };

/** UI state that is not part of the document and never enters undo history. */
export interface UiState {
  /** Selected element ids (top-level or nested) and zone ids prefixed `zone:`. Order = selection order. */
  selection: readonly string[];
  tool: Tool;
  view: View;
  /** Text element being edited inline on the canvas. */
  editingTextId: string | null;
  hoverId: string | null;
  /** Show the exact print bitmap (no overlays, no chrome). */
  paper: boolean;
  /** Draw the design canvas as the printer's dots (1-bit) instead of smooth. Paper preview always shows dots. */
  printDots: boolean;
  /** Preview ("try") values for fields; empty = each field's default. */
  values: FieldValues;
  /** Latest preview render report. */
  render: RenderReport;
}

export interface EditorState extends UiState {
  doc: Template;
  /** Increments on every document change (undo/redo included). Autosave watches it. */
  docVersion: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

export type { Element, Template };

/** Prefix that marks a zone id inside `selection`. */
export const ZONE_PREFIX = 'zone:';
export const zoneSel = (zoneId: string): string => `${ZONE_PREFIX}${zoneId}`;
export const isZoneSel = (sel: string): boolean => sel.startsWith(ZONE_PREFIX);
export const zoneIdOf = (sel: string): string => sel.slice(ZONE_PREFIX.length);
