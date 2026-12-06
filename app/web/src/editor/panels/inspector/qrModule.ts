/**
 * QR module-size arithmetic for the inspector (core draws square modules of whole dots; see core `render/codes.ts`).
 * Without encoding the data we only know the smallest QR: version 1, 21 × 21 modules.
 */

/** Modules across the smallest QR code (version 1). */
const V1_MODULES = 21;

/** House minimum: below this many dots per module, thermal prints scan poorly. */
export const MIN_MODULE_DOTS = 3;

/** Dots across the smallest QR (plus quiet zone on both sides) at `module` dots per module. */
export const smallestQrDots = (module: number, quietZone: number): number => (V1_MODULES + 2 * quietZone) * module;

/**
 * The most dots per module "auto" can reach in a w × h box: the smallest QR's whole-dot module that fits. Longer data
 * needs more modules, so the real size can only be smaller.
 */
export const autoModuleCeiling = (w: number, h: number, quietZone: number): number =>
  Math.floor(Math.min(w, h) / (V1_MODULES + 2 * quietZone));
