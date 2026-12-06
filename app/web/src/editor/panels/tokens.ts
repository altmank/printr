/** Placeholder insertion: `{fieldId}` tokens go into text, QR data and barcode data. */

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
