import type { ImageElement } from '@p1l/core';

/** Shared shape of every picker: a controlled `Sheet` (bottom sheet on phone, dialog on desktop). */
interface PickerBase {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// ---------------------------------------------------------------- IconPicker

export interface IconPickerProps extends PickerBase {
  /** Called with `set:name` (e.g. `lucide:flame`), ready for an `icon` element's `icon`. The sheet closes itself. */
  onPick: (iconId: string) => void;
  /** Highlight the icon currently on the element (`set:name`). */
  current?: string;
  /** Restrict to these set prefixes (e.g. `['lucide', 'mdi']`). Default: all bundled sets. */
  sets?: readonly string[];
}

// ---------------------------------------------------------------- ImageImport

/** Box the image will fill, in printer dots (8 dots/mm). Drives the crop aspect presets and the true-size preview. */
export interface ImageTarget {
  widthDots: number;
  heightDots: number;
}

/** The `image` element fields ImageImport sets. Spread straight into the element: `{ ...element, ...result.patch }`. */
export type ImagePatch = Required<Pick<ImageElement, 'src' | 'dither' | 'threshold' | 'brightness' | 'contrast' | 'invert'>>;

/**
 * What ImageImport hands back. Crop and rotation are baked into `patch.src` (a PNG data URI, downscaled to about
 * 2× the target box), so `crop` is never needed. The natural size lets the editor size a new element to the image's
 * aspect; it is kept out of `patch` because the element's own `w`/`h` are its box, not pixels.
 */
export interface ImageImportResult {
  readonly patch: ImagePatch;
  /** Pixel size of `patch.src`. */
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

export interface ImageImportProps extends PickerBase {
  onDone: (result: ImageImportResult) => void;
  /** The element's box. Default: the full 30x50 label (384×240 dots). */
  target?: ImageTarget;
  /** Start with this image (paste or drop on the canvas) instead of the "choose a file" step. */
  initialFile?: Blob;
}

// ---------------------------------------------------------------- ComponentBrowser

export interface ComponentBrowserProps extends PickerBase {
  /** Called with the library component id (as in `library/index.json`). The sheet closes itself. */
  onPick: (componentId: string) => void;
}
