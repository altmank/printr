import { useEffect, useRef } from 'react';
import { parse, pasteText, serialize } from '../model/clipboard';
import { deleteSelection, moveBy } from '../model/commands';
import { ACTIONS, runAction, selectedElements, type ActionEnv } from './actions';
import { isMacLike, isTypingTarget, matches } from './keymap';

const NUDGE: Record<string, [number, number]> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};

/** Escape-hatch for the picker: an image pasted from the system clipboard. */
export type PasteImage = (file: Blob) => void;

/**
 * Global designer shortcuts on `window`: the action registry, arrow nudges (one undo step per key burst), and the
 * native copy/cut/paste events (sync clipboard access, no permission prompt). Ignored while typing in a control.
 */
export function useShortcuts(env: ActionEnv, onPasteImage: PasteImage): void {
  const ref = useRef({ env, onPasteImage });
  ref.current = { env, onPasteImage };

  useEffect(() => {
    const mac = isMacLike();
    const bound = ACTIONS.filter((a) => a.shortcut && !a.nativeShortcut);
    let nudgeBurst = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isTypingTarget(e.target)) return;
      // Leave keys alone while an overlay (palette, dialog, sheet, menu) owns focus.
      if (e.target instanceof Element && e.target.closest('[role="dialog"],[role="menu"],[role="listbox"]')) return;
      const { env } = ref.current;
      const key = e.key.toLowerCase();
      const step = NUDGE[key];
      if (step && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const ids = env.store.getState().selection;
        if (!ids.length) return;
        e.preventDefault();
        if (!e.repeat && nudgeBurst === 0) env.store.endBurst();
        nudgeBurst++;
        const d = e.shiftKey ? 8 : 1;
        moveBy(env.store, ids, step[0] * d, step[1] * d, { coalesce: `nudge:${key}` });
        return;
      }
      const a = bound.find((x) => matches(x.shortcut ?? [], e, mac));
      if (!a) return;
      e.preventDefault();
      runAction(a, env);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (NUDGE[e.key.toLowerCase()] && nudgeBurst > 0) {
        nudgeBurst = 0;
        ref.current.env.store.endBurst();
      }
    };

    const skip = (e: ClipboardEvent) => isTypingTarget(e.target) || isTypingTarget(document.activeElement);

    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (skip(e) || !e.clipboardData) return;
      const { store } = ref.current.env;
      const ids = selectedElements(store.getState());
      if (!ids.length) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', serialize(store.getState().doc, ids));
      if (cut) deleteSelection(store);
    };

    const onPaste = (e: ClipboardEvent) => {
      if (skip(e) || !e.clipboardData) return;
      const text = e.clipboardData.getData('text/plain');
      if (text && parse(text)) {
        e.preventDefault();
        pasteText(ref.current.env.store, text);
        return;
      }
      const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
      if (file) {
        e.preventDefault();
        ref.current.onPasteImage(file);
      }
    };

    const copy = (e: ClipboardEvent) => onCopy(e, false);
    const cut = (e: ClipboardEvent) => onCopy(e, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('copy', copy);
    document.addEventListener('cut', cut);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', cut);
      document.removeEventListener('paste', onPaste);
    };
  }, []);
}
