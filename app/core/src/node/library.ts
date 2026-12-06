/**
 * Load a template library folder (`layouts/`, `components/`, `templates/`) from disk for Node tools and tests.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseComponent, parseLayout, type Issue } from '../schema/validate.ts';
import type { Component, Layout } from '../schema/template.ts';

export interface LoadedLibrary {
  readonly root: string;
  readonly layouts: ReadonlyMap<string, Layout>;
  readonly components: ReadonlyMap<string, Component>;
  readonly getLayout: (id: string) => Layout | undefined;
  readonly getComponent: (id: string) => Component | undefined;
  /** Files that failed to parse, with their issues. */
  readonly problems: readonly { file: string; issues: readonly Issue[] }[];
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsonFiles(p));
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}

/** Reads every layout and component under `root`. Components may reference each other, so they parse in two passes. */
export function loadLibrary(root: string): LoadedLibrary {
  const base = resolve(root);
  const read = (f: string): unknown => JSON.parse(readFileSync(f, 'utf8'));
  const layouts = new Map<string, Layout>();
  const components = new Map<string, Component>();
  const problems: { file: string; issues: readonly Issue[] }[] = [];

  for (const file of jsonFiles(join(base, 'layouts'))) {
    const r = parseLayout(read(file));
    if (r.ok) layouts.set(r.value.id, r.value);
    else problems.push({ file, issues: r.issues });
  }
  const componentFiles = jsonFiles(join(base, 'components'));
  for (const file of componentFiles) {
    const r = parseComponent(read(file));
    if (r.ok) components.set(r.value.id, r.value);
  }
  for (const file of componentFiles) {
    const r = parseComponent(read(file), { getComponent: (id) => components.get(id) });
    if (!r.ok) problems.push({ file, issues: r.issues });
  }
  return {
    root: base,
    layouts,
    components,
    getLayout: (id) => layouts.get(id),
    getComponent: (id) => components.get(id),
    problems,
  };
}

/** The nearest folder at or above `from` that holds a library `index.json`, or undefined. */
export function findLibraryRoot(from: string): string | undefined {
  let dir = resolve(from);
  for (;;) {
    const index = join(dir, 'index.json');
    if (existsSync(index)) {
      try {
        const j = JSON.parse(readFileSync(index, 'utf8')) as { schema?: unknown };
        if (j.schema === 'p1l-library/1') return dir;
      } catch {
        // not a library index; keep looking
      }
    }
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}
