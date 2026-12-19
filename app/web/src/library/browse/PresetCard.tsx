import { Trash2 } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { labelStore, presetStore, type Preset } from '@/library/store';
import { prefillQuickPrint } from '@/library/quickprint/handoff';
import { deletePreset, presetValues, usePrintPreset } from '@/library/quickprint/presetActions';
import { TemplateCard } from './TemplateCard';

/**
 * A pinned preset on Home: the label drawn with the preset's values. Tap prints in one step (print sheet with
 * "Edit first"); the star unpins it.
 */
export function PresetCard({ preset }: { preset: Preset }) {
  const [, navigate] = useLocation();
  const printPreset = usePrintPreset();
  const template = labelStore.resolveTemplate(preset.templateId);
  if (!template) return null;
  const values = presetValues(preset, template);
  return (
    <TemplateCard
      id={preset.id}
      template={template}
      values={values}
      name={preset.name}
      meta={`Preset · ${template.name}`}
      favorite
      onToggleFavorite={() => void presetStore.setFavorite(preset.id, false)}
      onPrint={() => printPreset(preset)}
      editLabel="Edit first"
      onEdit={() => {
        prefillQuickPrint({ templateId: preset.templateId, values });
        navigate(routes.print(preset.templateId));
      }}
      menu={[{ label: 'Delete preset', icon: <Trash2 />, danger: true, onSelect: () => void deletePreset(preset) }]}
    />
  );
}
