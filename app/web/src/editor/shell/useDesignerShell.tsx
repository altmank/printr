import { useMemo, useState, type ReactNode } from 'react';
import { IconPicker, ImageImport } from '@/pickers';
import { toast } from '@/ui';
import { useEditorStore } from '../model/context';
import { insertIcon, insertImage } from '../model/commands';
import type { ActionEnv } from './actions';
import { CheatSheet } from './CheatSheet';
import { CommandPalette } from './CommandPalette';
import { useShortcuts } from './useShortcuts';

type Picker = { kind: 'image'; file?: Blob } | { kind: 'icon' } | null;

/**
 * Shared shell plumbing for both layouts: the action env, global shortcuts, and the overlays they open (palette, cheat
 * sheet, image and icon pickers). Render `overlays` once anywhere in the layout.
 */
export function useDesignerShell(onPrint: (() => void) | undefined): { env: ActionEnv; overlays: ReactNode } {
  const store = useEditorStore();
  const [palette, setPalette] = useState(false);
  const [cheat, setCheat] = useState(false);
  const [picker, setPicker] = useState<Picker>(null);

  const env = useMemo<ActionEnv>(
    () => ({
      store,
      openPalette: () => setPalette(true),
      openCheatSheet: () => setCheat(true),
      openImagePicker: () => setPicker({ kind: 'image' }),
      openIconPicker: () => setPicker({ kind: 'icon' }),
      print: onPrint ?? (() => toast('Printing arrives soon')),
    }),
    [store, onPrint],
  );

  useShortcuts(env, (file) => setPicker({ kind: 'image', file }));

  const close = (open: boolean) => {
    if (!open) setPicker(null);
  };

  const overlays = (
    <>
      <CommandPalette open={palette} onOpenChange={setPalette} env={env} />
      <CheatSheet open={cheat} onOpenChange={setCheat} />
      <ImageImport
        open={picker?.kind === 'image'}
        onOpenChange={close}
        {...(picker?.kind === 'image' && picker.file ? { initialFile: picker.file } : {})}
        onDone={(r) => {
          insertImage(store, r.patch, { w: r.naturalWidth, h: r.naturalHeight });
          setPicker(null);
        }}
      />
      <IconPicker open={picker?.kind === 'icon'} onOpenChange={close} onPick={(icon) => insertIcon(store, icon)} />
    </>
  );

  return { env, overlays };
}
