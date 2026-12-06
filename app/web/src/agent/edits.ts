/**
 * Edit ops for the open document (`applyEdits`). Ops arrive as JSON from an agent, so their shape is checked here;
 * every failure names the op (`ops[2] (update): …`) and says what would work instead.
 */
import { ELEMENT_TYPES, parseTemplate, type Element, type Field, type Template } from '@p1l/core';
import type { DocumentDraft } from './host';
import { AgentError, EDIT_OPS, ErrorCode, TEMPLATE_PROPS, type EditOp, type EditOpKind, type TemplateProp } from './protocol';

type Obj = Record<string, unknown>;
type Fail = (code: ErrorCode, message: string) => never;

interface Slot {
  readonly list: Element[];
  readonly index: number;
  readonly el: Element;
}

const REQUIRED_PROPS: readonly TemplateProp[] = ['name', 'media'];

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isValue = (v: unknown) => v === null || typeof v === 'string' || typeof v === 'boolean' || isNum(v);
const listOf = (ids: readonly string[]) => (ids.length ? ids.join(', ') : '(none)');
const clamp = (index: number, len: number) => Math.min(Math.max(Math.trunc(index), 0), len);

function collectIds(list: readonly Element[], out: string[] = []): string[] {
  for (const el of list) {
    out.push(el.id);
    if (el.type === 'group' && Array.isArray(el.children)) collectIds(el.children, out);
  }
  return out;
}

function find(list: Element[], id: string): Slot | null {
  for (let index = 0; index < list.length; index++) {
    const el = list[index]!;
    if (el.id === id) return { list, index, el };
    if (el.type === 'group' && Array.isArray(el.children)) {
      const s = find(el.children, id);
      if (s) return s;
    }
  }
  return null;
}

function freshId(type: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) if (!taken.has(`${type}-${n}`)) return `${type}-${n}`;
}

function checkShape(raw: unknown, fail: Fail): EditOp {
  if (!isObj(raw)) fail(ErrorCode.InvalidParams, 'each op must be an object like {"op": "update", "id": "title", "set": {...}}');
  const op = raw.op;
  if (typeof op !== 'string' || !(EDIT_OPS as readonly string[]).includes(op)) {
    fail(ErrorCode.InvalidParams, `unknown op ${JSON.stringify(op)}; ops: ${EDIT_OPS.join(', ')}`);
  }
  const need = (key: string, ok: (v: unknown) => boolean, what: string) => {
    if (!ok(raw[key])) fail(ErrorCode.InvalidParams, `"${key}" must be ${what}`);
  };
  const optional = (key: string, ok: (v: unknown) => boolean, what: string) => {
    if (raw[key] !== undefined) need(key, ok, what);
  };
  switch (op as EditOpKind) {
    case 'replace':
      need('template', (v) => isObj(v) && Array.isArray(v.elements), 'a template object with an "elements" array');
      break;
    case 'add':
      need('element', isObj, 'an element object');
      optional('parent', isId, 'a group id');
      optional('index', isNum, 'a number');
      break;
    case 'update':
      need('id', isId, 'an element id');
      need('set', isObj, 'an object of properties to change');
      break;
    case 'remove':
      need('id', isId, 'an element id');
      break;
    case 'move':
      need('id', isId, 'an element id');
      need('index', isNum, 'a number (position in the parent list; 0 = bottom)');
      optional('parent', (v) => v === null || isId(v), 'a group id, or null for the top level');
      break;
    case 'setProps':
      need('set', isObj, 'an object of template properties');
      break;
    case 'upsertField':
      need('field', (v) => isObj(v) && isId(v.id), 'a field object with an "id"');
      break;
    case 'removeField':
      need('id', isId, 'a field id');
      break;
    case 'setValue':
      need('field', isId, 'a field id');
      need('value', isValue, 'a string, number, boolean, or null to clear it');
      break;
    case 'select':
      need('ids', (v) => Array.isArray(v) && v.every(isId), 'an array of element ids');
      break;
  }
  return raw as unknown as EditOp;
}

function noElement(id: string, t: Template): string {
  return `no element "${id}"; ids: ${listOf(collectIds(t.elements))}`;
}

function noField(id: string, t: Template): string {
  return `no field "${id}"; fields: ${listOf((t.fields ?? []).map((f) => f.id))}`;
}

function groupChildren(t: Template, id: string, fail: Fail): Element[] {
  const slot = find(t.elements, id) ?? fail(ErrorCode.NotFound, `no group "${id}"; ids: ${listOf(collectIds(t.elements))}`);
  if (slot.el.type !== 'group') fail(ErrorCode.InvalidParams, `"${id}" is a ${slot.el.type}, not a group`);
  return slot.el.children;
}

function applyOne(d: DocumentDraft, op: EditOp, fail: Fail): void {
  const t = d.template;
  switch (op.op) {
    case 'replace': {
      d.template = structuredClone(op.template);
      const ids = new Set(collectIds(d.template.elements));
      d.selection = d.selection.filter((id) => ids.has(id));
      return;
    }
    case 'add': {
      const el = structuredClone(op.element);
      if (!(ELEMENT_TYPES as readonly string[]).includes(el.type)) {
        fail(ErrorCode.InvalidParams, `element "type" must be one of ${ELEMENT_TYPES.join(', ')}`);
      }
      const taken = new Set(collectIds(t.elements));
      if (!el.id) el.id = freshId(el.type, taken);
      for (const id of collectIds([el])) {
        if (taken.has(id)) fail(ErrorCode.InvalidParams, `id "${id}" is already used; pick another, or omit "id" to get a generated one`);
      }
      const list = op.parent === undefined ? t.elements : groupChildren(t, op.parent, fail);
      list.splice(clamp(op.index ?? list.length, list.length), 0, el);
      return;
    }
    case 'update': {
      const el = (find(t.elements, op.id) ?? fail(ErrorCode.NotFound, noElement(op.id, t))).el as unknown as Obj;
      for (const [k, v] of Object.entries(op.set)) {
        if ((k === 'id' || k === 'type') && v !== el[k]) {
          fail(ErrorCode.InvalidParams, `"${k}" can't change; remove the element and add a new one`);
        }
        if (k === 'children') fail(ErrorCode.InvalidParams, '"children" can\'t be set with update; use add, move and remove');
      }
      for (const [k, v] of Object.entries(op.set)) {
        if (v === null) delete el[k];
        else el[k] = structuredClone(v);
      }
      return;
    }
    case 'remove': {
      const slot = find(t.elements, op.id) ?? fail(ErrorCode.NotFound, noElement(op.id, t));
      const gone = new Set(collectIds([slot.el]));
      slot.list.splice(slot.index, 1);
      d.selection = d.selection.filter((id) => !gone.has(id));
      return;
    }
    case 'move': {
      const slot = find(t.elements, op.id) ?? fail(ErrorCode.NotFound, noElement(op.id, t));
      let target = slot.list;
      if (op.parent === null) target = t.elements;
      else if (op.parent !== undefined) {
        if (op.parent === op.id) fail(ErrorCode.InvalidParams, `can't move "${op.id}" into itself`);
        if (collectIds([slot.el]).includes(op.parent)) {
          fail(ErrorCode.InvalidParams, `can't move "${op.id}" into its own descendant "${op.parent}"`);
        }
        target = groupChildren(t, op.parent, fail);
      }
      slot.list.splice(slot.index, 1);
      target.splice(clamp(op.index, target.length), 0, slot.el);
      return;
    }
    case 'setProps': {
      for (const [k, v] of Object.entries(op.set)) {
        if (!(TEMPLATE_PROPS as readonly string[]).includes(k)) {
          fail(
            ErrorCode.InvalidParams,
            `"${k}" can't be set with setProps; allowed: ${TEMPLATE_PROPS.join(', ')} ` +
              '(elements: add/update/remove/move; fields: upsertField/removeField)',
          );
        }
        if (v === null && (REQUIRED_PROPS as readonly string[]).includes(k)) fail(ErrorCode.InvalidParams, `"${k}" is required and can't be removed`);
      }
      const props = t as unknown as Obj;
      for (const [k, v] of Object.entries(op.set)) {
        if (v === null) delete props[k];
        else props[k] = structuredClone(v);
      }
      return;
    }
    case 'upsertField': {
      const field: Field = structuredClone(op.field);
      const fields = (t.fields ??= []);
      const at = fields.findIndex((f) => f.id === field.id);
      if (at < 0) fields.push(field);
      else fields[at] = field;
      return;
    }
    case 'removeField': {
      const fields = t.fields ?? [];
      const at = fields.findIndex((f) => f.id === op.id);
      if (at < 0) fail(ErrorCode.NotFound, noField(op.id, t));
      fields.splice(at, 1);
      if (fields.length === 0) delete t.fields;
      delete d.values[op.id];
      return;
    }
    case 'setValue':
      if (!t.fields?.some((f) => f.id === op.field)) fail(ErrorCode.NotFound, noField(op.field, t));
      if (op.value === null) delete d.values[op.field];
      else d.values[op.field] = op.value;
      return;
    case 'select': {
      const ids = new Set(collectIds(t.elements));
      const missing = op.ids.filter((id) => !ids.has(id));
      if (missing.length) {
        fail(ErrorCode.NotFound, `no element ${missing.map((id) => `"${id}"`).join(', ')}; ids: ${listOf([...ids])}`);
      }
      d.selection = [...op.ids];
      return;
    }
  }
}

/** Apply ops in order, mutating `draft` (an immer draft or a plain object). Throws {@link AgentError} on the first bad op. */
export function applyEditOps(draft: DocumentDraft, ops: readonly EditOp[]): void {
  if (!Array.isArray(ops)) throw new AgentError(ErrorCode.InvalidParams, '"ops" must be an array of edit ops');
  ops.forEach((raw: unknown, i) => {
    const name = isObj(raw) && typeof raw.op === 'string' ? raw.op : '?';
    const fail: Fail = (code, message) => {
      throw new AgentError(code, `ops[${i}] (${name}): ${message}`);
    };
    applyOne(draft, checkShape(raw, fail), fail);
  });
}

/** Parse and validate a template; throws InvalidTemplate (data: the issues) when it has errors. */
export function validateDocument(template: unknown): Template {
  const r = parseTemplate(template);
  if (r.ok) return r.value;
  const errors = r.issues.filter((i) => i.severity === 'error');
  const shown = errors.slice(0, 3).map((i) => `${i.path || '(template)'}: ${i.message}`).join('; ');
  const more = errors.length > 3 ? `; +${errors.length - 3} more` : '';
  throw new AgentError(ErrorCode.InvalidTemplate, `${errors.length} problem(s): ${shown}${more}`, r.issues);
}

/** Apply ops, then validate the result. Inside a transact recipe, a throw from either step aborts the change. */
export function applyAndValidate(draft: DocumentDraft, ops: readonly EditOp[]): void {
  applyEditOps(draft, ops);
  validateDocument(draft.template);
}
