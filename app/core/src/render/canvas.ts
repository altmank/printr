/**
 * The canvas abstraction. Core never touches DOM globals: callers pass a CanvasFactory.
 * - Browser: `browserCanvasFactory()` (OffscreenCanvas, falling back to document.createElement('canvas')).
 * - Node: `nodeCanvasFactory()` from `@p1l/core/node` (@napi-rs/canvas).
 * The 2D context is the standard CanvasRenderingContext2D surface; @napi-rs/canvas matches it.
 */
export type RenderContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface RenderCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): RenderContext2D | null;
}

/** Anything drawImage accepts on the factory's canvases (HTMLImageElement, ImageBitmap, @napi-rs Image, a canvas). */
export type DrawableImage = CanvasImageSource;

export interface CanvasFactory {
  create(width: number, height: number): RenderCanvas;
  /** Decode an image (PNG/JPEG/WebP/SVG) from bytes or a data URI. */
  loadImage(src: Uint8Array | string): Promise<DrawableImage & { readonly width: number; readonly height: number }>;
  /** Register a font face so `ctx.font` can use it. `family` is the CSS family name core uses. */
  registerFont(data: Uint8Array, family: string, descriptors: { weight: string; style: 'normal' | 'italic' }): Promise<void>;
}

/** Resolves library-relative asset paths (images, SVG) to bytes. */
export type AssetResolver = (path: string) => Promise<Uint8Array>;

export function browserCanvasFactory(): CanvasFactory {
  return {
    create(width, height) {
      if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height) as unknown as RenderCanvas;
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      return c as unknown as RenderCanvas;
    },
    async loadImage(src) {
      const blob = typeof src === 'string' ? await (await fetch(src)).blob() : new Blob([src as BlobPart]);
      if (!(await isSvg(blob))) return createImageBitmap(blob);
      // Chrome's createImageBitmap rejects SVG blobs; decode through an <img>, then rasterise.
      const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return await createImageBitmap(img);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    async registerFont(data, family, d) {
      const face = new FontFace(family, data as unknown as ArrayBuffer, { weight: d.weight, style: d.style });
      await face.load();
      (document.fonts as unknown as { add(f: FontFace): void }).add(face);
    },
  };
}

/** Whether a blob holds SVG (by type, or by its first bytes: `<svg` or an XML prolog). */
async function isSvg(blob: Blob): Promise<boolean> {
  if (blob.type === 'image/svg+xml') return true;
  const head = new TextDecoder().decode(await blob.slice(0, 256).arrayBuffer()).trimStart();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')) || head.startsWith('<!--');
}
