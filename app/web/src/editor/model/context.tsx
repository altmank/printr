import { createContext, useContext, useSyncExternalStore } from 'react';
import type { EditorStore } from './store';
import type { EditorState } from './types';

const StoreContext = createContext<EditorStore | null>(null);
export const EditorProvider = StoreContext.Provider;

export function useEditorStore(): EditorStore {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useEditorStore outside <EditorProvider>');
  return s;
}

/** Subscribe to a slice of editor state. Selectors must return stable references (state fields, primitives). */
export function useEditor<T>(selector: (s: EditorState) => T): T {
  const store = useEditorStore();
  const get = () => selector(store.getState());
  return useSyncExternalStore(store.subscribe, get, get);
}
