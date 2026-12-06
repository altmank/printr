/** JSON Schema (draft 2020-12) for each document kind, generated from the zod schemas. */
import { z } from 'zod';
import { Component, Layout, LibraryIndex, Template } from './template.ts';

const BASE = 'https://p1l.local/schema/';

function gen(schema: z.ZodType, id: string, title: string): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: 'draft-2020-12', unrepresentable: 'any', io: 'input', cycles: 'ref', reused: 'inline' });
  return { ...js, $id: BASE + id, title };
}

export function jsonSchemas(): Record<string, Record<string, unknown>> {
  return {
    'p1l-template-1.schema.json': gen(Template, 'p1l-template-1.schema.json', 'P1L label template (p1l-template/1)'),
    'p1l-component-1.schema.json': gen(Component, 'p1l-component-1.schema.json', 'P1L component (p1l-component/1)'),
    'p1l-layout-1.schema.json': gen(Layout, 'p1l-layout-1.schema.json', 'P1L layout preset (p1l-layout/1)'),
    'p1l-library-1.schema.json': gen(LibraryIndex, 'p1l-library-1.schema.json', 'P1L library index (p1l-library/1)'),
  };
}
