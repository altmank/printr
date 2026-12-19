/**
 * Stray page text selections (a double-tap or long-press on a label in the chrome) make the bottom sheet refuse to be
 * dragged down: vaul does not start a drag while any page text is highlighted. On phones nothing outside a text field
 * is meant to be selectable, so a selection that does not sit in the field being touched is dropped at pointerdown,
 * before the sheet decides whether to drag.
 */
import { useEffect } from 'react';

interface SelectionLike {
  readonly isCollapsed: boolean;
  readonly anchorNode: Node | null;
  removeAllRanges(): void;
  toString(): string;
}

const isEditable = (n: Node | null): boolean => {
  const el = n && 'closest' in n ? (n as Element) : (n?.parentElement ?? null);
  return !!el?.closest('input, textarea, [contenteditable=""], [contenteditable="true"]');
};

/**
 * Drops `sel` unless it is empty, lives in an editable element that contains the touched `target`, or the touch is on
 * a text field. Text highlighted inside an input counts too: Chrome reports it as a collapsed selection whose text is
 * not empty, and vaul checks the text.
 */
export function clearStraySelection(sel: SelectionLike | null, target: EventTarget | null): boolean {
  if (!sel || (sel.isCollapsed && sel.toString() === '')) return false;
  const anchor = sel.anchorNode;
  const t = target as Node | null;
  if (t && isEditable(t)) return false;
  if (anchor && isEditable(anchor) && t && typeof t.contains === 'function' && (anchor.contains(t) || t.contains(anchor))) return false;
  sel.removeAllRanges();
  return true;
}

/** While mounted, drop stray selections at every pointerdown (capture phase, ahead of the sheet's own handlers). */
export function useClearStraySelection(): void {
  useEffect(() => {
    const onDown = (e: PointerEvent) => void clearStraySelection(document.getSelection(), e.target);
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
}
