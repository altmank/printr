/**
 * What a history entry can do: print again (print sheet), edit first (Quick print pre-filled), open in the designer
 * as a new label, delete.
 */
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { labelStore, newLabelId, printHistory, type HistoryEntry } from '@/library/store';
import { prefillQuickPrint } from '@/library/quickprint/handoff';
import { openPrintSheet } from '@/library/quickprint/PrintSheet';
import { toast } from '@/ui';
import { sameTemplate } from './historyView';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function printedOn(t: number): string {
  const d = new Date(t);
  return `Printed ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export function useHistoryActions() {
  const [, navigate] = useLocation();

  /** Quick print with the entry's values: the label itself when unchanged since, else the snapshot (reprint screen). */
  const editFirst = (e: HistoryEntry) => {
    if (e.labelId && sameTemplate(e.template, labelStore.resolveTemplate(e.labelId))) {
      prefillQuickPrint({ templateId: e.labelId, values: e.values, stockKey: e.stock?.key });
      navigate(routes.print(e.labelId));
    } else {
      navigate(routes.reprint(e.id));
    }
  };

  return {
    editFirst,
    /** The same label, values, stock and count, through the print sheet. */
    printAgain: (e: HistoryEntry) =>
      openPrintSheet({
        template: e.template,
        labelId: e.labelId,
        name: e.name,
        values: e.values,
        stock: e.stock,
        copies: e.copies,
        context: printedOn(e.printedAt),
        onEdit: () => editFirst(e),
      }),
    /** A new label in My labels from the template as printed, opened in the designer. */
    openInDesigner: async (e: HistoryEntry) => {
      try {
        const id = newLabelId();
        const now = Date.now();
        await labelStore.putLabel({
          id,
          template: { ...structuredClone(e.template), id, name: `${e.template.name} copy` },
          createdAt: now,
          updatedAt: now,
          favorite: false,
          lastValues: { ...e.values },
        });
        navigate(routes.edit(id));
      } catch (err) {
        toast.error("Couldn't make the label", { description: errorText(err) });
      }
    },
    remove: async (e: HistoryEntry) => {
      await printHistory.remove(e.id);
      toast('Removed from history');
    },
  };
}
