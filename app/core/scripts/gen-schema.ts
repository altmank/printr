/**
 * Writes the JSON Schema files from the zod schemas (single source of truth).
 * Run: pnpm --dir app/core gen:schema   (a test fails when the committed files are stale)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { jsonSchemas } from '../src/schema/json-schema.ts';

const dir = fileURLToPath(new URL('../schema/', import.meta.url));
for (const [file, schema] of Object.entries(jsonSchemas())) {
  writeFileSync(dir + file, `${JSON.stringify(schema, null, 2)}\n`);
  console.log(`wrote schema/${file}`);
}
