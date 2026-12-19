/** Placeholder insertion: `{fieldId}` tokens go into text, QR data and barcode data; bare ids go into `{=…}`. */
import { placeholderSpans } from '../model/placeholderSpans';

export const token = (fieldId: string): string => `{${fieldId}}`;

/** Insert `tok` into `text`, replacing [start, end). Returns the new text and the caret position after the token. */
export function insertAt(text: string, start: number, end: number, tok: string): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start, text.length));
  const b = Math.max(a, Math.min(end, text.length));
  return { text: text.slice(0, a) + tok + text.slice(b), caret: a + tok.length };
}

/** Append `tok` to the end of `text`, with a space when the text doesn't already end in whitespace. */
export function appendToken(text: string, tok: string): string {
  if (text.length === 0 || /\s$/.test(text)) return text + tok;
  return `${text} ${tok}`;
}

/**
 * Where the caret sits inside the expression of a computed value `{=…}` (after `=`, before the first `|` or `}`), as
 * [exprStart, exprEnd]. An unclosed `{=…` being typed counts too. Undefined elsewhere (formatter arguments included).
 */
export function exprAt(text: string, start: number, end: number): readonly [number, number] | undefined {
  for (const sp of placeholderSpans(text)) {
    if (sp.kind === 'expr' && sp.headExact && start >= sp.exprStart && end <= sp.headEnd) return [sp.exprStart, sp.headEnd];
    if (start < sp.end && end > sp.start) return undefined;
  }
  // Still being typed: `{=` with only expression characters up to the caret, and no closing brace after it.
  const open = /(^|[^{])\{\s*=([^{}|\\]*)$/.exec(text.slice(0, start));
  if (!open || /[{}|\\]/.test(text.slice(start, end))) return undefined;
  return [start - open[2]!.length, start];
}

/**
 * Insert field `fieldId` at the selection [start, end): as `{fieldId}`, or as the bare id when the selection is inside
 * an expression, with spaces where the id would otherwise run into a neighbour (`a*` + `mg` → `a* mg`; ids may contain
 * `-`, so `a-` + `mg` would read as one id).
 */
export function insertField(text: string, start: number, end: number, fieldId: string): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start, text.length));
  const b = Math.max(a, Math.min(end, text.length));
  const expr = exprAt(text, a, b);
  if (!expr) return insertAt(text, a, b, token(fieldId));
  const before = a > expr[0] ? text[a - 1]! : '';
  const after = b < expr[1] ? text[b]! : '';
  const pre = before === '' || /[\s(]/.test(before) ? '' : ' ';
  const post = after === '' || /[\s)]/.test(after) ? '' : ' ';
  const next = insertAt(text, a, b, pre + fieldId + post);
  return { text: next.text, caret: a + pre.length + fieldId.length };
}
