/**
 * Dev scenes for the Publish dialog with a fake publisher: `#/dev/app/<publish|publish-setup|publish-errors|publish-done>`.
 */
import type { Template } from '@p1l/core';
import { catalog } from '@/library/catalog';
import type { PublishStatus, TemplatePublisher } from '@/platform/registry-native';
import { PublishDialog } from '@/app/publish/PublishDialog';

const signedIn: PublishStatus = { git: true, gh: true, login: 'octo-labels', repo: 'altmank/printr-templates', permission: 'READ', cloneDir: '' };

function fake(status: PublishStatus, instant = false): TemplatePublisher {
  return {
    status: async () => status,
    publish: async () => {
      if (!instant) await new Promise((r) => setTimeout(r, 400));
      return { mode: 'pr', commit: '3f9c2a1e', branch: 'printr/kitchen-spice-jar', url: 'https://github.com/altmank/printr-templates/pull/42', unchanged: false };
    },
  };
}

function sample(): Template {
  const base = catalog.templates.find((e) => e.template.fields?.length)?.template ?? catalog.templates[0]!.template;
  return { ...base, id: 'my/lab', samples: undefined } as Template;
}

export function PublishLab({ scene }: { scene?: string | undefined }) {
  const t = sample();
  const close = () => {};
  switch (scene) {
    case 'publish-setup':
      return <PublishDialog template={t} onClose={close} publisher={fake({ ...signedIn, gh: false, login: null })} />;
    case 'publish-errors':
      return (
        <PublishDialog
          template={{ ...t, fields: [...(t.fields ?? []), { id: 'phone', type: 'text', label: 'Phone' }] } as Template}
          onClose={close}
          publisher={fake(signedIn)}
        />
      );
    case 'publish-done': {
      const p = fake(signedIn, true);
      // auto-press the button once the form is up
      setTimeout(() => (document.querySelector('[role=dialog] button.primary, [role=dialog] button[class*=primary]') as HTMLButtonElement | null)?.click(), 800);
      return <PublishDialog template={t} onClose={close} publisher={p} />;
    }
    default:
      return <PublishDialog template={t} onClose={close} publisher={fake(signedIn)} />;
  }
}
