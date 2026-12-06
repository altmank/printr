/**
 * Label rendering for the app. Import from '@/render'.
 * - renderLabel(template, values, opts) → { canvas, bitmap, layout, issues, overflow, engine }
 * - useThumbnail(template, values?, { scale, eager }) → { ref, label, error }  (lazy, cached, idle-queued)
 * - <TemplateThumb template values? scale? eager? crisp? />  (LabelThumb + useThumbnail)
 */
export { renderLabel, thumbnailValues, type RenderLabelOptions, type RenderedLabel } from './renderLabel';
export { requestThumbnail, useThumbnail, type ThumbnailState, type UseThumbnailOptions } from './useThumbnail';
export { TemplateThumb, type TemplateThumbProps } from './TemplateThumb';
export { componentTemplate } from './component';
export { labelDims, type LabelDims } from './media';
