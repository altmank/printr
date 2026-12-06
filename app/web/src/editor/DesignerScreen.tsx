import { useEffect, useRef, useState } from 'react';
import { FileQuestion } from 'lucide-react';
import { useLocation } from 'wouter';
import type { Template } from '@p1l/core';
import { setOpenDesigner } from '@/app/open-designer';
import { routes } from '@/app/routes';
import { getPlatform, type AppPlatform } from '@/platform';
import { duplicateTemplate, getLabel, isSavedId, resolveTemplate, saveTemplate } from '@/library/store';
import { Button, EmptyState, useIsPhone } from '@/ui';
import { DesktopDesigner } from './desktop/DesktopDesigner';
import { SaveIndicator } from './SaveIndicator';
import { startAutosave, type SaveState } from './model/autosave';
import { EditorProvider } from './model/context';
import { sampleDoc } from './model/sample';
import { createEditorStore, type EditorStore } from './model/store';
import { PhoneDesigner } from './phone/PhoneDesigner';

/** Id of the in-memory demo document (not saved). */
const SAMPLE_ID = 'sample';

type Load =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'ready'; store: EditorStore; labelId: string | null };

/**
 * The designer at `#/edit/:id`. Saved labels (`my/…`) open directly and autosave; a bundled template id is first
 * duplicated into My labels (bundled docs are read-only); `sample` opens the demo document in memory.
 */
export function DesignerScreen({ docId }: { docId: string }) {
  const [, navigate] = useLocation();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [save, setSave] = useState<SaveState>('saved');
  const saveRef = useRef<SaveState>('saved');
  const isPhone = useIsPhone();

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    const open = (doc: Template, labelId: string | null) => live && setLoad({ state: 'ready', store: createEditorStore(doc), labelId });
    if (docId === SAMPLE_ID) open(sampleDoc(), null);
    else if (isSavedId(docId)) {
      void getLabel(docId).then((l) => (l ? open(l.template, l.id) : live && setLoad({ state: 'missing' })));
    } else if (resolveTemplate(docId)) {
      void duplicateTemplate(docId).then((id) => live && navigate(routes.edit(id), { replace: true }));
    } else setLoad({ state: 'missing' });
    return () => {
      live = false;
    };
  }, [docId, navigate]);

  useEffect(() => {
    if (load.state !== 'ready') return;
    const { store, labelId } = load;
    const onSave = (st: SaveState) => {
      saveRef.current = st;
      setSave(st);
    };
    onSave('saved');
    const autosave = labelId ? startAutosave(store, (doc) => saveTemplate(labelId, doc), onSave) : null;
    const flush = () => void autosave?.flush();
    setOpenDesigner({
      labelId,
      store,
      getValues: () => store.getState().values as Readonly<Record<string, string | number | boolean>>,
      setValues: (values) => store.setUi({ values }),
      isDirty: () => (autosave ? saveRef.current !== 'saved' : store.getState().docVersion > 0),
    });
    // Save before the page can go away: hidden (tab switch, app backgrounded, window closing; fires before pagehide),
    // pagehide/beforeunload (close, reload), and when a text input loses focus (inline editor, inspector).
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusout', flush);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    // Native close (Tauri window, Android pause): the platform waits for the save. Optional until it lands in AppPlatform.
    const app: AppPlatform & { onBeforeClose?: (cb: () => Promise<void> | void) => () => void } = getPlatform().app;
    const offClose = app.onBeforeClose?.(() => autosave?.flush());
    return () => {
      offClose?.();
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('focusout', flush);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
      autosave?.dispose();
      setOpenDesigner(null);
    };
  }, [load]);

  if (load.state === 'loading') return null;
  if (load.state === 'missing') {
    return (
      <EmptyState
        icon={<FileQuestion />}
        title="Label not found"
        action={<Button variant="primary" onClick={() => navigate(routes.home)}>Back to library</Button>}
      >
        It may have been deleted, or the link is from another device.
      </EmptyState>
    );
  }
  const status = load.labelId ? <SaveIndicator state={save} /> : null;
  const onPrint = load.labelId ? () => navigate(routes.print(load.labelId ?? '')) : undefined;
  return (
    <EditorProvider value={load.store}>
      {isPhone ? <PhoneDesigner onPrint={onPrint} /> : <DesktopDesigner status={status} onPrint={onPrint} />}
    </EditorProvider>
  );
}
