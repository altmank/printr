/**
 * The registry manifest, `index.json` (`p1l-registry/1`). Spec: docs/registry.md.
 * Objects are loose (unknown keys are dropped, not errors) so older apps keep reading registries that gain fields.
 */
import { z } from 'zod';
import { LibraryId } from '../schema/common.ts';
import { LibraryIndex } from '../schema/template.ts';

export const REGISTRY_SCHEMA = 'p1l-registry/1';
/** The public registry (github.com/altmank/printr-templates, CC0). */
export const DEFAULT_REGISTRY_URL = 'https://raw.githubusercontent.com/altmank/printr-templates/main/';

/** Byte limits per file type. */
export const REGISTRY_LIMITS = { index: 4 << 20, json: 512 << 10, asset: 1 << 20, preview: 256 << 10 } as const;

export const RegistryPath = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9._/-]*$/, 'lower-case letters, digits, . _ - and /')
  .refine((p) => p.split('/').every((s) => s !== '' && s !== '.' && s !== '..'), 'no empty, "." or ".." segments');

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'hex SHA-256');

export const RegistryKind = z.enum(['template', 'component', 'layout', 'asset']);
export type RegistryKind = z.infer<typeof RegistryKind>;

export const RegistryFileRef = z.object({ path: RegistryPath, sha256: Sha256, bytes: z.number().int().nonnegative() });
export type RegistryFileRef = z.infer<typeof RegistryFileRef>;

export const RegistryEntry = z
  .object({
    kind: RegistryKind,
    /** Library id; required except for assets. */
    id: LibraryId.optional(),
    ...RegistryFileRef.shape,
    /** Document schema, e.g. `p1l-template/1`; required except for assets. */
    schema: z.string().optional(),
    version: z.string().optional(),
    title: z.string().optional(),
    category: z.string().optional(),
    tags: z.array(z.string()).optional(),
    /** Media keys the template is designed for, or `["any"]`. */
    sizes: z.array(z.string()).optional(),
    description: z.string().optional(),
    thumbnail: RegistryFileRef.optional(),
    featured: z.boolean().optional(),
    order: z.number().optional(),
    license: z.string().optional(),
  })
  .superRefine((e, ctx) => {
    if (e.kind !== 'asset' && (!e.id || !e.schema)) ctx.addIssue({ code: 'custom', message: `${e.kind} entries need id and schema` });
  });
export type RegistryEntry = z.infer<typeof RegistryEntry>;

export const RegistryIndex = z.object({
  $schema: z.string().optional(),
  schema: z.literal(REGISTRY_SCHEMA),
  name: z.string(),
  /** ISO time the index was generated. */
  generated: z.string(),
  categories: LibraryIndex.shape.categories,
  entries: z.array(RegistryEntry),
});
export type RegistryIndex = z.infer<typeof RegistryIndex>;
export type RegistryCategory = RegistryIndex['categories'][number];

/** Folder each kind lives in. */
export const KIND_DIRS = { template: 'templates', component: 'components', layout: 'layouts', asset: 'assets' } as const;

/**
 * Where a document lives, as in library/: `templates/<id>.json`, `components/<id>.json`, and `<id>.json` for layouts
 * (whose ids already start with `layouts/`).
 */
export function documentPath(kind: Exclude<RegistryKind, 'asset'>, id: string): string {
  return kind === 'layout' ? `${id}.json` : `${KIND_DIRS[kind]}/${id}.json`;
}

/** The id of the document at `path` (inverse of documentPath). */
export function documentId(kind: Exclude<RegistryKind, 'asset'>, path: string): string {
  return (kind === 'layout' ? path : path.slice(KIND_DIRS[kind].length + 1)).slice(0, -'.json'.length);
}
export const PREVIEW_DIR = 'previews';

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
