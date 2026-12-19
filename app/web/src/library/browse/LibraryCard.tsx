import { Bookmark, Download, Trash2 } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import {
  deleteLabel, duplicateTemplate, exportLabelsToFile, setFavorite, useFavorites, usePresets, usePrints,
} from '@/library/store';
import { usePrintPreset } from '@/library/quickprint/presetActions';
import { labelDims } from '@/render';
import { toast, type MenuEntry } from '@/ui';
import type { LibraryItem } from './filter';
import { ago, compactSize } from './meta';
import { TemplateCard } from './TemplateCard';
import { useLibraryView } from './useLibrarySearch';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Card actions wired to the store and router: print, edit (bundled ones are copied first), duplicate, favorite. */
export function useCardActions() {
  const [, navigate] = useLocation();
  return {
    print: (id: string) => navigate(routes.print(id)),
    edit: async (item: LibraryItem) => {
      if (item.saved) return navigate(routes.edit(item.id));
      try {
        const id = await duplicateTemplate(item.id);
        toast(`Copied “${item.name}” to My labels`);
        navigate(routes.edit(id));
      } catch (e) {
        toast.error(`Couldn’t copy “${item.name}”`, { description: errorText(e) });
      }
    },
    duplicate: async (item: LibraryItem) => {
      try {
        const id = await duplicateTemplate(item.id);
        toast.success(`Duplicated “${item.name}” to My labels`, { action: { label: 'Edit', onClick: () => navigate(routes.edit(id)) } });
      } catch (e) {
        toast.error(`Couldn’t duplicate “${item.name}”`, { description: errorText(e) });
      }
    },
    exportOne: async (item: LibraryItem) => {
      try {
        if ((await exportLabelsToFile([item.id])) === 'saved') toast.success(`Exported “${item.name}”`);
      } catch (e) {
        toast.error('Export failed', { description: errorText(e) });
      }
    },
  };
}

export interface LibraryCardProps {
  item: LibraryItem;
  /** `recent`: the meta line says when it was last printed. */
  context?: 'recent' | 'library' | undefined;
}

/** A TemplateCard for a library item with the standard actions and meta line. */
export function LibraryCard({ item, context = 'library' }: LibraryCardProps) {
  const actions = useCardActions();
  const favorite = useFavorites().includes(item.id);
  const printedAt = usePrints().get(item.id)?.lastPrintedAt;
  const presets = usePresets(item.id);
  const printPreset = usePrintPreset();

  const size = compactSize(labelDims(item.template.media).label);
  const { categoryNames } = useLibraryView();
  const category = item.category ? categoryNames.get(item.category) : undefined;
  const meta =
    context === 'recent' && printedAt
      ? `Printed ${ago(printedAt)}`
      : item.saved
        ? [printedAt ? `Printed ${ago(printedAt)}` : item.updatedAt ? `Edited ${ago(item.updatedAt)}` : undefined, size].filter(Boolean).join(' · ')
        : [size, item.source ? `from ${item.source}` : category].filter(Boolean).join(' · ');
  const presetsMeta = presets.length ? `${presets.length} preset${presets.length === 1 ? '' : 's'}` : '';

  // Presets print in one tap (through the print sheet, which also offers "Edit first").
  const presetEntries: MenuEntry[] = presets.length
    ? [{ heading: 'Print a preset' }, ...presets.map((p) => ({ label: p.name, icon: <Bookmark />, onSelect: () => printPreset(p) }))]
    : [];
  const own: MenuEntry[] = item.saved
    ? [
        { label: 'Export…', icon: <Download />, onSelect: () => void actions.exportOne(item) },
        { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => void deleteLabel(item.id) },
      ]
    : [];
  const menu: MenuEntry[] = [...presetEntries, ...(presetEntries.length && own.length ? (['separator'] as const) : []), ...own];

  return (
    <TemplateCard
      id={item.id}
      template={item.template}
      meta={[meta, presetsMeta].filter(Boolean).join(' · ')}
      favorite={favorite}
      onToggleFavorite={() => void setFavorite(item.id, !favorite)}
      onPrint={() => actions.print(item.id)}
      onEdit={() => void actions.edit(item)}
      onDuplicate={() => void actions.duplicate(item)}
      menu={menu}
    />
  );
}
