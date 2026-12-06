/** Small LRU of rendered thumbnails, keyed by a content hash of template + values + scale. */
import type { FieldValues, Template } from '@p1l/core';
import type { RenderedLabel } from './renderLabel';

export function fnv1a(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function thumbKey(template: Template, values: FieldValues | undefined, scale: number, theme = ''): string {
  return `${fnv1a(JSON.stringify(template))}:${fnv1a(JSON.stringify(values ?? {}))}:${scale}:${theme}`;
}

export class Lru<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly max: number) {}
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, v: V): void {
    this.map.delete(key);
    this.map.set(key, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size(): number {
    return this.map.size;
  }
}

export const thumbCache = new Lru<RenderedLabel>(240);
