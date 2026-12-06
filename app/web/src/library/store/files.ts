/** JSON import/export of labels through the platform's file layer. */
import { parseTemplate } from '@p1l/core';
import { libraryLookups } from '@/library/catalog';
import { getPlatform } from '@/platform';
import { sortImport, type ImportSkip } from './importCheck';
import { labelStore } from './instance';

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'label';
}

/** Export one label (ids of length 1), some, or all. Resolves `cancelled` if the user backs out. */
export async function exportLabelsToFile(ids?: readonly string[]): Promise<'saved' | 'cancelled'> {
  const data = labelStore.exportLabels(ids);
  const single = data.labels.length === 1 ? data.labels[0] : undefined;
  const name = single ? `${slug(single.template.name)}.p1l.json` : `printr-labels-${new Date().toISOString().slice(0, 10)}.json`;
  return getPlatform().files.save({
    suggestedName: name,
    mimeType: 'application/json',
    data: JSON.stringify(data, null, 2),
  });
}

export interface ImportReport {
  readonly imported: number;
  readonly skipped: readonly ImportSkip[];
}

/** Bytes of a picked or dropped file. */
export interface ImportFile {
  readonly name: string;
  readonly blob: Blob;
}

const checkTemplate = (t: unknown) => parseTemplate(t, libraryLookups).issues;

/** Import files as new labels. Bad files and invalid templates are skipped and reported; the rest still land. */
export async function importFiles(files: readonly ImportFile[]): Promise<ImportReport> {
  const items: unknown[] = [];
  const skipped: ImportSkip[] = [];
  for (const f of files) {
    const sorted = sortImport(f.name, await f.blob.text(), checkTemplate);
    items.push(...sorted.items);
    skipped.push(...sorted.skipped);
  }
  const imported = items.length ? await labelStore.importLabels({ labels: items }) : 0;
  return { imported, skipped };
}

/** Pick JSON files and import them. Null if the user backs out. */
export async function pickAndImport(): Promise<ImportReport | null> {
  const files = await getPlatform().files.open({ accept: ['.json', 'application/json'], multiple: true });
  return files.length ? importFiles(files) : null;
}

/** Pick JSON files and import them as new labels. Returns the number imported (0 if cancelled). */
export async function importLabelsFromFile(): Promise<number> {
  return (await pickAndImport())?.imported ?? 0;
}
