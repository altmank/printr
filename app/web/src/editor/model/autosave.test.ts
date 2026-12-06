import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Template } from '@p1l/core';
import { startAutosave, type SaveState } from './autosave';
import { sampleDoc } from './sample';
import { createEditorStore } from './store';

describe('autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('debounces bursts into one save and reports state', async () => {
    const store = createEditorStore(sampleDoc());
    const saved: Template[] = [];
    const states: SaveState[] = [];
    const a = startAutosave(store, async (d) => { saved.push(d); }, (s) => states.push(s), 500);
    store.transact('Rename', (d) => { d.name = 'A'; });
    vi.advanceTimersByTime(200);
    store.transact('Rename', (d) => { d.name = 'B'; });
    vi.advanceTimersByTime(499);
    expect(saved).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved.map((d) => d.name)).toEqual(['B']);
    expect(states.at(-1)).toBe('saved');
    a.dispose();
  });

  it('ignores UI-only changes; flush writes immediately', async () => {
    const store = createEditorStore(sampleDoc());
    const save = vi.fn(async () => {});
    const a = startAutosave(store, save, () => {});
    store.setUi({ tool: 'text' });
    await a.flush();
    expect(save).not.toHaveBeenCalled();
    store.transact('Rename', (d) => { d.name = 'C'; });
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
    a.dispose();
  });

  it('UI-only updates do not push the save back', async () => {
    const store = createEditorStore(sampleDoc());
    const save = vi.fn(async () => {});
    const a = startAutosave(store, save, () => {}, 500);
    store.transact('Rename', (d) => { d.name = 'E'; });
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(100);
      store.setUi({ hoverId: null, tool: i % 2 ? 'text' : 'select' });
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(1);
    a.dispose();
  });

  it('reports errors', async () => {
    const store = createEditorStore(sampleDoc());
    const states: SaveState[] = [];
    const a = startAutosave(store, () => Promise.reject(new Error('quota')), (s) => states.push(s));
    store.transact('Rename', (d) => { d.name = 'D'; });
    await a.flush();
    expect(states.at(-1)).toBe('error');
    a.dispose();
  });
});
