import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useSyncExternalStore, type ReactNode } from 'react';
import { TooltipProvider } from '@/ui';
import { EditorProvider } from '../model/context';
import { sampleDoc } from '../model/sample';
import { createEditorStore } from '../model/store';
import { zoneSel, type EditorState } from '../model/types';
import { FieldsPanel, InsertPanel, Inspector, LayersPanel } from './index';

// Server rendering needs a server snapshot; the app's hook is client-only, so give it one here.
vi.mock('../model/context', async (importActual) => {
  const real = await importActual<typeof import('../model/context')>();
  return {
    ...real,
    useEditor: <T,>(selector: (s: EditorState) => T): T => {
      const store = real.useEditorStore();
      const get = () => selector(store.getState());
      return useSyncExternalStore(store.subscribe, get, get);
    },
  };
});

function render(selection: string[], node: ReactNode): string {
  const store = createEditorStore(sampleDoc());
  store.setUi({ selection });
  return renderToStaticMarkup(
    <TooltipProvider>
      <EditorProvider value={store}>{node}</EditorProvider>
    </TooltipProvider>,
  );
}

describe('panels render (smoke)', () => {
  it('Inspector: nothing selected shows the label section and fields', () => {
    const html = render([], <Inspector />);
    expect(html).toContain('data-testid="inspector-label-size"');
    expect(html).toContain('data-testid="field-location"');
  });

  it.each([
    ['title', 'inspector-text-size'],
    ['flow', 'inspector-shape-kind'],
    ['band', 'inspector-shape-fill'],
    ['divider', 'inspector-line-stroke'],
    ['qr', 'inspector-qr-ecc'],
    ['icon', 'inspector-icon-color'],
    [zoneSel('body'), 'inspector-zone-name'],
  ])('Inspector: %s shows %s', (id, testId) => {
    const html = render([id], <Inspector />);
    expect(html).toContain(`data-testid="${testId}"`);
  });

  it('Inspector: multi-select shows align row', () => {
    expect(render(['title', 'qr'], <Inspector />)).toContain('data-testid="inspector-arrange-align"');
  });

  it('LayersPanel lists elements top-most first', () => {
    const html = render(['title'], <LayersPanel />);
    expect(html.indexOf('data-testid="layer-caption"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="layer-caption"')).toBeLessThan(html.indexOf('data-testid="layer-title"'));
  });

  it('FieldsPanel and InsertPanel render', () => {
    expect(render([], <FieldsPanel />)).toContain('data-testid="field-tag"');
    expect(render([], <InsertPanel />)).toBeDefined();
  });
});
