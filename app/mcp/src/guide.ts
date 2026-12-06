/**
 * get_authoring_guide: everything an agent needs to author good PrintR templates without reading the repo.
 * Assembled at call time from Core's SCHEMA.md and Content's STYLE.md / ICONS.md, so it never goes stale.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FONTS } from '../../core/src/fonts/registry.ts';
import { MEDIA_SIZES } from '../../core/src/schema/media.ts';
import { EDIT_OPS } from './shared/protocol.ts';

export const GUIDE_TOPICS = ['quickstart', 'schema', 'style', 'icons', 'edits', 'all'] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

async function readDoc(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return `(${path} is not available yet)`;
  }
}

function quickstart(): string {
  const media = Object.values(MEDIA_SIZES)
    .map((m) => `- \`${m.key}\` (${m.label}): ${m.width} × ${m.height} dots${m.verified ? '' : ' (unverified: not printed on real stock yet)'}`)
    .join('\n');
  const fonts = FONTS.map((f) => `- \`${f.id}\` (${f.name}, weights ${f.weights.join('/')}): ${f.hint}`).join('\n');
  return `# PrintR authoring quickstart

PrintR prints on a REEKON P1L thermal printer: **1-bit black on white, 8 dots/mm, 384-dot-wide head**. A label is a
JSON template (\`schema: "p1l-template/1"\`). Every coordinate and size is in **dots**; (0,0) is top-left, y goes down.

## Media
${media}
Default to \`30x50\` (landscape 384 × 240) unless the user asks for the tall label.

## Workflow
1. Read \`style\` (house style) once. It sets the grid (8 dots), the type scale, stroke weights and field naming.
2. Write the template. Start from a similar library template (\`list_templates\`, \`get_template\`) when there is one.
3. \`validate_template\` → fix every error (paths such as \`elements[3].fill\` are exact).
4. \`render_preview\` → look at the image. It shows the exact dots the printer makes. Check the long-value sample too.
5. \`save_template\` puts it in the user's PrintR library ("Agent" collection). \`open_in_app\` shows it to the user.
6. Print only when the user asks: \`print_label\` (the app asks the user to confirm). Each print uses a real label.

## Live editing
\`get_open_document\` reads what the user has open in the designer. \`edit_open_document\` applies ops as one undo step
the user sees happen. Op details: topic \`edits\`.

## Fonts (use only these ids)
${fonts}

## Rules that matter most
- Think in 1-bit: no greys. Thin lines under 2 dots vanish; text under ~14 dots is hard to read.
- Keep content inside a margin of about 8–12 dots. Thermal heads are blurry at the very edge.
- Avoid wide solid black (bars or lines wider than half the label); it can stick on vinyl.
- Fields are the print form: \`snake_case\` ids, sentence-case labels, realistic defaults, plus \`samples\` with
  "long values" and "minimal".
- Icons are Iconify ids \`set:name\` from lucide, tabler or mdi (topic \`icons\` lists verified picks).
`;
}

function edits(): string {
  return `# edit_open_document ops

\`ops\` is a list applied atomically as ONE undo step. If any op fails, or the result doesn't validate, nothing
changes and the error names the op (\`ops[2] (update): …\`). Ops: ${EDIT_OPS.map((o) => `\`${o}\``).join(', ')}.

| op | members | effect |
|---|---|---|
| replace | template | replace the whole template |
| add | element, parent?, index? | insert an element (top level, or into group \`parent\`); index defaults to on top. A missing id is generated |
| update | id, set | shallow-merge \`set\` into the element; \`null\` removes a key; id/type can't change |
| remove | id | delete an element (and its children) |
| move | id, index, parent? | reorder (z-order) or move into/out of a group (\`parent: null\` = top level) |
| setProps | set | template props: name, description, tags, category, meta, media, layout, zones, defaults, samples |
| upsertField | field | add or replace a field (by id) |
| removeField | id | delete a field and its preview value |
| setValue | field, value | designer preview value for a field (\`null\` clears); not saved in the template |
| select | ids | set the selection, so the user sees what you mean |

Pass \`base_revision\` (from get_open_document) to fail instead of overwriting when the user edited in between.

Example: \`[{"op":"update","id":"title","set":{"size":40}},{"op":"select","ids":["title"]}]\`
`;
}

export async function authoringGuide(repoRoot: string, topic: GuideTopic = 'quickstart'): Promise<string> {
  const parts: Record<Exclude<GuideTopic, 'all'>, () => Promise<string>> = {
    quickstart: async () => quickstart(),
    schema: () => readDoc(join(repoRoot, 'app/core/SCHEMA.md')),
    style: () => readDoc(join(repoRoot, 'library/STYLE.md')),
    icons: () => readDoc(join(repoRoot, 'library/ICONS.md')),
    edits: async () => edits(),
  };
  if (topic !== 'all') {
    const body = await parts[topic]();
    return topic === 'quickstart' ? `${body}\nMore: get_authoring_guide with topic ${GUIDE_TOPICS.filter((t) => t !== 'quickstart').join(' | ')}.` : body;
  }
  return (await Promise.all(Object.values(parts).map((f) => f()))).join('\n\n---\n\n');
}
