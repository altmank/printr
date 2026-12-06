/**
 * The one registry of designer actions. Shortcuts, the ⌘K palette, the cheat sheet, menus and the phone context menu
 * all read from here, so a label, an icon or a shortcut is defined once.
 */
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownToLine,
  ArrowUpToLine,
  BoxSelect,
  BringToFront,
  Circle,
  ClipboardPaste,
  Command,
  Copy,
  CopyPlus,
  EyeOff,
  FileText,
  Grip,
  Group,
  Image,
  Keyboard,
  LayoutDashboard,
  Lock,
  Maximize,
  Minus,
  MousePointer2,
  Printer,
  QrCode,
  Redo2,
  RotateCw,
  Scan,
  ScanBarcode,
  Scissors,
  SendToBack,
  Shapes,
  Square,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { copySelection, pasteText } from '../model/clipboard';
import * as cmd from '../model/commands';
import type { EditorStore } from '../model/store';
import { findElement, locate } from '../model/tree';
import { isZoneSel, type EditorState, type Tool } from '../model/types';
import { fitView, zoomStep, zoomTo } from '../canvas/view';

/** What an action can reach besides the store: overlays the shell owns. */
export interface ActionEnv {
  store: EditorStore;
  openPalette: () => void;
  openCheatSheet: () => void;
  openImagePicker: () => void;
  openIconPicker: () => void;
  print: () => void;
}

export type ActionGroup = 'Edit' | 'Arrange' | 'Insert' | 'Tools' | 'View' | 'Help';

export interface Action {
  id: string;
  group: ActionGroup;
  /** Static label, or one that reads state ("Undo Move", "Unlock"). */
  label: string | ((s: EditorState) => string);
  /** Stable name for lists (cheat sheet) when `label` reads state. */
  name?: string;
  icon?: LucideIcon;
  /** Key combos (see keymap.ts). The first one is shown. */
  shortcut?: readonly string[];
  /** Shortcut is handled by a native browser event (copy/cut/paste), not keydown. Shown, never bound. */
  nativeShortcut?: boolean;
  /** Extra search words for the palette. */
  keywords?: string;
  /** Keep out of the palette (still bound and listed in the cheat sheet). */
  paletteHidden?: boolean;
  enabled?: (s: EditorState) => boolean;
  run: (env: ActionEnv) => void;
}

// ------------------------------------------------------------------ selection predicates (pure, tested)

/** Selected element ids (zones dropped). */
export const selectedElements = (s: EditorState): string[] => s.selection.filter((id) => !isZoneSel(id));
export const hasSelection = (s: EditorState): boolean => s.selection.length > 0;
export const hasElements = (s: EditorState): boolean => selectedElements(s).length > 0;

/** ≥ 2 selected elements that share a parent (what `group` needs). */
export function canGroup(s: EditorState): boolean {
  const ids = selectedElements(s);
  if (ids.length < 2) return false;
  const parents = new Set<string | null | undefined>(ids.map((id) => {
    const at = locate(s.doc, id);
    return at ? at.parentId : undefined;
  }));
  return parents.size === 1 && !parents.has(undefined);
}

export const canUngroup = (s: EditorState): boolean => selectedElements(s).some((id) => findElement(s.doc, id)?.type === 'group');

export const allLocked = (s: EditorState): boolean => {
  const ids = selectedElements(s);
  return ids.length > 0 && ids.every((id) => findElement(s.doc, id)?.locked === true);
};

export const allHidden = (s: EditorState): boolean => {
  const ids = selectedElements(s);
  return ids.length > 0 && ids.every((id) => findElement(s.doc, id)?.hidden === true);
};

/** The selected text element, when exactly one text is selected. */
export function selectedText(s: EditorState): string | null {
  const ids = selectedElements(s);
  if (ids.length !== 1 || !ids[0]) return null;
  return findElement(s.doc, ids[0])?.type === 'text' ? ids[0] : null;
}

// ------------------------------------------------------------------ tools

export interface ToolSpec {
  tool: Tool;
  label: string;
  icon: LucideIcon;
  key?: string;
}

/** Rail order. `image` and `icon` open pickers; the rest are canvas tools. */
export const TOOLS: readonly ToolSpec[] = [
  { tool: 'select', label: 'Select', icon: MousePointer2, key: 'v' },
  { tool: 'text', label: 'Text', icon: Type, key: 't' },
  { tool: 'rect', label: 'Rectangle', icon: Square, key: 'r' },
  { tool: 'ellipse', label: 'Ellipse', icon: Circle, key: 'o' },
  { tool: 'line', label: 'Line', icon: Minus, key: 'l' },
  { tool: 'image', label: 'Image', icon: Image },
  { tool: 'icon', label: 'Icon', icon: Shapes, key: 'k' },
  { tool: 'qr', label: 'QR code', icon: QrCode, key: 'q' },
  { tool: 'zone', label: 'Zone', icon: LayoutDashboard, key: 'z' },
];

/** Activate a rail tool: pickers open; drawing tools (QR included) arm the canvas: drag to size, click for the default. */
export function activateTool(env: ActionEnv, tool: Tool): void {
  if (tool === 'image') return env.openImagePicker();
  if (tool === 'icon') return env.openIconPicker();
  env.store.setUi({ tool, editingTextId: null });
}

/** Esc: leave text editing, then clear the selection, then return to the select tool. */
export function escape(store: EditorStore): void {
  const s = store.getState();
  if (s.editingTextId) store.setUi({ editingTextId: null });
  else if (s.selection.length) cmd.select(store, []);
  else if (s.tool !== 'select') store.setUi({ tool: 'select' });
}

// ------------------------------------------------------------------ registry

const ALIGN: { edge: cmd.AlignEdge; label: string; icon: LucideIcon }[] = [
  { edge: 'left', label: 'Align left', icon: AlignStartVertical },
  { edge: 'hcenter', label: 'Align centre', icon: AlignCenterVertical },
  { edge: 'right', label: 'Align right', icon: AlignEndVertical },
  { edge: 'top', label: 'Align top', icon: AlignStartHorizontal },
  { edge: 'vcenter', label: 'Align middle', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
];

const INSERTS: { kind: cmd.InsertKind; label: string; icon: LucideIcon; keywords?: string }[] = [
  { kind: 'text', label: 'Insert text', icon: Type, keywords: 'words title' },
  { kind: 'rect', label: 'Insert rectangle', icon: Square, keywords: 'box shape square' },
  { kind: 'ellipse', label: 'Insert ellipse', icon: Circle, keywords: 'circle oval shape' },
  { kind: 'line', label: 'Insert line', icon: Minus, keywords: 'rule divider' },
  { kind: 'qr', label: 'Insert QR code', icon: QrCode, keywords: 'qr link url' },
  { kind: 'barcode', label: 'Insert barcode', icon: ScanBarcode, keywords: 'code128 ean' },
  { kind: 'zone', label: 'Insert zone', icon: LayoutDashboard, keywords: 'area layout region' },
];

export const ACTIONS: readonly Action[] = [
  // Edit
  {
    id: 'undo', name: 'Undo', group: 'Edit', icon: Undo2, shortcut: ['mod+z'],
    label: (s) => (s.undoLabel ? `Undo ${s.undoLabel}` : 'Undo'),
    enabled: (s) => s.canUndo, run: ({ store }) => store.undo(),
  },
  {
    id: 'redo', name: 'Redo', group: 'Edit', icon: Redo2, shortcut: ['mod+shift+z', 'mod+y'],
    label: (s) => (s.redoLabel ? `Redo ${s.redoLabel}` : 'Redo'),
    enabled: (s) => s.canRedo, run: ({ store }) => store.redo(),
  },
  {
    id: 'cut', group: 'Edit', label: 'Cut', icon: Scissors, shortcut: ['mod+x'], nativeShortcut: true, enabled: hasElements,
    run: ({ store }) => {
      void copySelection(store).then(() => cmd.deleteSelection(store));
    },
  },
  {
    id: 'copy', group: 'Edit', label: 'Copy', icon: Copy, shortcut: ['mod+c'], nativeShortcut: true, enabled: hasElements,
    run: ({ store }) => void copySelection(store),
  },
  {
    id: 'paste', group: 'Edit', label: 'Paste', icon: ClipboardPaste, shortcut: ['mod+v'], nativeShortcut: true,
    run: ({ store }) => {
      void navigator.clipboard.readText().then((text) => pasteText(store, text));
    },
  },
  {
    id: 'duplicate', group: 'Edit', label: 'Duplicate', icon: CopyPlus, shortcut: ['mod+d'], enabled: hasElements,
    run: ({ store }) => cmd.duplicateSelection(store),
  },
  {
    id: 'delete', group: 'Edit', label: 'Delete', icon: Trash2, shortcut: ['delete', 'backspace'], enabled: hasSelection,
    keywords: 'remove', run: ({ store }) => cmd.deleteSelection(store),
  },
  {
    id: 'selectAll', group: 'Edit', label: 'Select all', icon: BoxSelect, shortcut: ['mod+a'],
    enabled: (s) => s.doc.elements.length > 0, run: ({ store }) => cmd.selectAll(store),
  },
  {
    id: 'editText', group: 'Edit', label: 'Edit text', icon: Type, shortcut: ['enter'], enabled: (s) => selectedText(s) !== null,
    run: ({ store }) => store.setUi({ editingTextId: selectedText(store.getState()) }),
  },
  {
    id: 'lock', name: 'Lock or unlock', group: 'Edit', icon: Lock, label: (s) => (allLocked(s) ? 'Unlock' : 'Lock'), enabled: hasElements,
    keywords: 'unlock freeze', run: ({ store }) => {
      const s = store.getState();
      cmd.setLocked(store, selectedElements(s), !allLocked(s));
    },
  },
  {
    id: 'hide', name: 'Hide or show', group: 'Edit', icon: EyeOff, label: (s) => (allHidden(s) ? 'Show' : 'Hide'), enabled: hasElements,
    keywords: 'visible show', run: ({ store }) => {
      const s = store.getState();
      cmd.setHidden(store, selectedElements(s), !allHidden(s));
    },
  },
  {
    id: 'escape', group: 'Edit', label: 'Deselect', shortcut: ['escape'], paletteHidden: true, run: ({ store }) => escape(store),
  },
  // Arrange
  { id: 'group', group: 'Arrange', label: 'Group', icon: Group, shortcut: ['mod+g'], enabled: canGroup, run: ({ store }) => cmd.group(store) },
  { id: 'ungroup', group: 'Arrange', label: 'Ungroup', icon: Ungroup, shortcut: ['mod+shift+g'], enabled: canUngroup, run: ({ store }) => cmd.ungroup(store) },
  { id: 'forward', group: 'Arrange', label: 'Bring forward', icon: ArrowUpToLine, shortcut: ['mod+]'], enabled: hasElements, run: ({ store }) => cmd.reorder(store, 'forward') },
  { id: 'backward', group: 'Arrange', label: 'Send backward', icon: ArrowDownToLine, shortcut: ['mod+['], enabled: hasElements, run: ({ store }) => cmd.reorder(store, 'backward') },
  { id: 'front', group: 'Arrange', label: 'Bring to front', icon: BringToFront, shortcut: ['mod+shift+]'], enabled: hasElements, run: ({ store }) => cmd.reorder(store, 'front') },
  { id: 'back', group: 'Arrange', label: 'Send to back', icon: SendToBack, shortcut: ['mod+shift+['], enabled: hasElements, run: ({ store }) => cmd.reorder(store, 'back') },
  {
    id: 'rotate', group: 'Arrange', label: 'Rotate 90°', icon: RotateCw, enabled: hasElements, keywords: 'turn',
    run: ({ store }) => cmd.rotate(store, selectedElements(store.getState()), 90),
  },
  ...ALIGN.map<Action>((a) => ({
    id: `align-${a.edge}`, group: 'Arrange', label: a.label, icon: a.icon, enabled: hasSelection,
    run: ({ store }) => cmd.align(store, a.edge),
  })),
  {
    id: 'distribute-h', group: 'Arrange', label: 'Distribute horizontally', icon: AlignHorizontalSpaceAround,
    enabled: (s) => s.selection.length >= 3, run: ({ store }) => cmd.distribute(store, 'h'),
  },
  {
    id: 'distribute-v', group: 'Arrange', label: 'Distribute vertically', icon: AlignVerticalSpaceAround,
    enabled: (s) => s.selection.length >= 3, run: ({ store }) => cmd.distribute(store, 'v'),
  },
  // Insert (palette)
  ...INSERTS.map<Action>((i) => ({
    id: `insert-${i.kind}`, group: 'Insert', label: i.label, icon: i.icon, keywords: i.keywords,
    run: ({ store }) => void cmd.insertElement(store, i.kind),
  })),
  { id: 'insert-image', group: 'Insert', label: 'Insert image…', icon: Image, keywords: 'picture photo logo', run: (env) => env.openImagePicker() },
  { id: 'insert-icon', group: 'Insert', label: 'Insert icon…', icon: Shapes, keywords: 'symbol pictogram', run: (env) => env.openIconPicker() },
  // Tools (letters)
  ...TOOLS.map<Action>((t) => ({
    id: `tool-${t.tool}`, group: 'Tools', label: `${t.label} tool`, icon: t.icon, paletteHidden: true,
    ...(t.key ? { shortcut: [t.key] } : {}),
    run: (env) => activateTool(env, t.tool),
  })),
  // View
  { id: 'zoomIn', group: 'View', label: 'Zoom in', icon: ZoomIn, shortcut: ['mod+=', 'mod+shift+=', 'mod++'], run: ({ store }) => zoomStep(store, 1) },
  { id: 'zoomOut', group: 'View', label: 'Zoom out', icon: ZoomOut, shortcut: ['mod+-'], run: ({ store }) => zoomStep(store, -1) },
  { id: 'zoomFit', group: 'View', label: 'Zoom to fit', icon: Maximize, shortcut: ['0'], keywords: 'fit view', run: ({ store }) => fitView(store) },
  { id: 'zoom100', group: 'View', label: 'Zoom to 100 %', icon: Scan, shortcut: ['1'], keywords: 'actual size', run: ({ store }) => zoomTo(store, 1) },
  {
    id: 'paper', name: 'Paper preview', group: 'View', icon: FileText, shortcut: ['p'], keywords: 'print preview bitmap',
    label: (s) => (s.paper ? 'Hide paper preview' : 'Show paper preview'),
    run: ({ store }) => store.setUi((s) => ({ paper: !s.paper })),
  },
  {
    id: 'printDots', name: 'Print dots', group: 'View', icon: Grip, shortcut: ['shift+d'], keywords: 'pixels 1-bit bitmap smooth dither',
    label: (s) => (s.printDots ? 'Show smooth canvas' : 'Show print dots'),
    run: ({ store }) => store.setUi((s) => ({ printDots: !s.printDots })),
  },
  { id: 'print', group: 'View', label: 'Print…', icon: Printer, shortcut: ['mod+p'], run: (env) => env.print() },
  // Help
  { id: 'palette', group: 'Help', label: 'Command palette', icon: Command, shortcut: ['mod+k'], paletteHidden: true, run: (env) => env.openPalette() },
  { id: 'cheatsheet', group: 'Help', label: 'Keyboard shortcuts', icon: Keyboard, shortcut: ['?'], keywords: 'help keys', run: (env) => env.openCheatSheet() },
];

const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));

export function action(id: string): Action {
  const a = BY_ID.get(id);
  if (!a) throw new Error(`Unknown action ${id}`);
  return a;
}

export const labelOf = (a: Action, s: EditorState): string => (typeof a.label === 'function' ? a.label(s) : a.label);
export const isEnabled = (a: Action, s: EditorState): boolean => a.enabled?.(s) ?? true;

/** Run if enabled. Returns whether it ran. */
export function runAction(a: Action, env: ActionEnv): boolean {
  if (!isEnabled(a, env.store.getState())) return false;
  a.run(env);
  return true;
}

const ARROWS = ['arrowleft', 'arrowup', 'arrowright', 'arrowdown'];

/** Rows the cheat sheet lists that are not single actions. `hold` is a modifier held with any of `keys`. */
export const EXTRA_SHORTCUTS: readonly { group: ActionGroup; label: string; keys: readonly string[]; hold?: string }[] = [
  { group: 'Arrange', label: 'Nudge 1 dot', keys: ARROWS },
  { group: 'Arrange', label: 'Nudge 1 mm', keys: ARROWS, hold: 'shift' },
];

