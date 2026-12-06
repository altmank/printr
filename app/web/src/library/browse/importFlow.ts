/** Importing labels from the library screens: pick or drop JSON files, then say what landed and what didn't. */
import { importFiles, pickAndImport, type ImportFile, type ImportReport } from '@/library/store';
import { toast } from '@/ui';
import { setHomeView } from './homeView';

/** Validator messages can list every allowed value; keep the toast to one readable clause. */
const short = (reason: string) => {
  const first = reason.split(/\.\s|\n/)[0] ?? reason;
  return first.length > 64 ? `${first.slice(0, 63)}…` : first;
};

const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

/** Toasts for an import: added (with a Show action) and skipped (first reasons, then a count). */
export function reportImport(r: ImportReport): void {
  if (r.imported > 0) {
    toast.success(`Added ${plural(r.imported, 'label')}`, {
      action: { label: 'Show', onClick: () => setHomeView({ section: 'mine', category: undefined, query: '' }) },
    });
  }
  if (r.skipped.length > 0) {
    const shown = r.skipped.slice(0, 2).map((x) => `${x.what}: ${short(x.reason)}`);
    const more = r.skipped.length - shown.length;
    const description = [...shown, ...(more > 0 ? [`and ${more} more`] : [])].join(' · ');
    const title = r.imported > 0 ? `Skipped ${plural(r.skipped.length, 'item')}` : "Couldn't import";
    toast.error(title, { description });
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Open the file picker and import. */
export async function runImport(): Promise<void> {
  try {
    const r = await pickAndImport();
    if (r) reportImport(r);
  } catch (e) {
    toast.error('Import failed', { description: errorText(e) });
  }
}

/** Import dropped files (only .json are considered). */
export async function importDropped(files: readonly ImportFile[]): Promise<void> {
  const json = files.filter((f) => f.name.toLowerCase().endsWith('.json') || f.blob.type === 'application/json');
  if (json.length === 0) {
    toast.error("Couldn't import", { description: 'Drop .json label files exported from PrintR.' });
    return;
  }
  try {
    reportImport(await importFiles(json));
  } catch (e) {
    toast.error('Import failed', { description: errorText(e) });
  }
}

/** True when a drag carries files (not text or a link). */
export const dragHasFiles = (dt: DataTransfer | null) => !!dt && [...dt.types].includes('Files');
