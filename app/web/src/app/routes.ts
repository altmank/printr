/**
 * Route table (hash routes). Screens live in their stream folders:
 *   library/  → Home, Quick print, New label (template gallery), History    (p1-ux-library)
 *   editor/   → Designer, desktop + phone                         (p1-ux-editor)
 *   settings/ → Settings                                          (p1-ux)
 * Navigate with `navigate(routes.edit(id))` from wouter's `useLocation()`.
 */
export const routes = {
  home: '/',
  /** Quick print a template or a saved label. */
  print: (id: string) => `/print/${encodeURIComponent(id)}`,
  /** Template gallery for "New label". */
  newLabel: '/new',
  /** Designer for a saved label (my labels) by id. */
  edit: (id: string) => `/edit/${encodeURIComponent(id)}`,
  settings: '/settings',
  /** Print history. */
  history: '/history',
  /** Quick print a history entry again (its template as printed, its values). */
  reprint: (entryId: string) => `/history/${encodeURIComponent(entryId)}`,
  /** Design-system sheet (dev). */
  ui: '/ui',
} as const;
