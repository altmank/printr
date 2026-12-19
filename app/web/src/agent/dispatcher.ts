/**
 * Turns bridge requests into {@link AgentHost} calls. Params arrive as JSON, so every one is checked here and a bad
 * one fails with InvalidParams naming the parameter and what would work.
 */
import type { FieldValue, Template } from '@p1l/core';
import { applyAndValidate, validateDocument } from './edits';
import type { AgentHost } from './host';
import {
  AGENT_COLLECTION, AgentError, ErrorCode, HOST_METHODS, SCREENS, type EditOp, type HostMethod, type Screen, MAX_COPIES
} from './protocol';

type Obj = Record<string, unknown>;

/** Runs one host method; resolves with its result or rejects with an {@link AgentError}. */
export type Dispatcher = (method: string, params: unknown) => Promise<unknown>;

const SOURCES = ['saved', 'bundled', 'all'] as const;
const OPEN_SCREENS = ['edit', 'print'] as const;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function invalid(message: string): never {
  throw new AgentError(ErrorCode.InvalidParams, message);
}

function optString(p: Obj, key: string): string | undefined {
  const v = p[key];
  if (v === undefined) return undefined;
  return typeof v === 'string' && v !== '' ? v : invalid(`"${key}" must be a non-empty string`);
}

function reqString(p: Obj, key: string): string {
  return optString(p, key) ?? invalid(`"${key}" is required`);
}

function optOneOf<T extends string>(p: Obj, key: string, allowed: readonly T[]): T | undefined {
  const v = p[key];
  if (v === undefined) return undefined;
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  return invalid(`"${key}" must be one of ${allowed.join(', ')}; got ${JSON.stringify(v)}`);
}

function optValues(p: Obj): Record<string, FieldValue> {
  const v = p.values;
  if (v === undefined) return {};
  const ok = isObj(v) && Object.values(v).every((x) => typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)));
  return ok ? (v as Record<string, FieldValue>) : invalid('"values" must be an object of field id → string, number or boolean');
}

function optCopies(p: Obj): number {
  const v = p.copies;
  if (v === undefined) return 1;
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_COPIES
    ? (v as number)
    : invalid(`"copies" must be a whole number from 1 to ${MAX_COPIES}; got ${JSON.stringify(v)}`);
}

async function loadLabel(host: AgentHost, id: string) {
  const found = await host.getLabel(id);
  if (!found) throw new AgentError(ErrorCode.NotFound, `no label "${id}"`);
  return found;
}

/** Build the request handler for `host`. Unknown methods fail with MethodNotFound. */
export function createDispatcher(host: AgentHost): Dispatcher {
  const handlers: Record<HostMethod, (p: Obj) => Promise<unknown>> = {
    status: async () => ({ ...(await host.status()), app: host.app }),

    listLabels: async (p) => ({
      labels: await host.listLabels({
        source: optOneOf(p, 'source', SOURCES) ?? 'all',
        query: optString(p, 'query'),
        collection: optString(p, 'collection'),
      }),
    }),

    getLabel: async (p) => {
      const { label, template } = await loadLabel(host, reqString(p, 'id'));
      return { label, template };
    },

    saveLabel: async (p) => {
      const id = optString(p, 'id');
      const collection = optString(p, 'collection') ?? AGENT_COLLECTION;
      if (p.template === undefined) invalid('"template" is required');
      validateDocument(p.template);
      return host.saveLabel(p.template as Template, { id, collection });
    },

    openLabel: async (p) => {
      const id = reqString(p, 'id');
      const screen = optOneOf(p, 'screen', OPEN_SCREENS) ?? 'edit';
      await host.openLabel(id, screen);
      return { screen };
    },

    getOpenDocument: async () => ({ document: host.getOpenDocument() }),

    applyEdits: async (p) => {
      if (!Array.isArray(p.ops) || p.ops.length === 0) invalid('"ops" must be a non-empty array of edit ops');
      const ops = p.ops as EditOp[];
      const label = optString(p, 'label') ?? 'Agent edit';
      const base = p.baseRevision;
      if (base !== undefined && !Number.isInteger(base)) invalid('"baseRevision" must be a whole number (the document\'s revision)');
      const doc = host.getOpenDocument();
      if (!doc) throw new AgentError(ErrorCode.NoOpenDocument, 'nothing is open in the designer; use open_in_app first');
      if (base !== undefined && base !== doc.revision) {
        invalid(`the document changed (revision ${doc.revision}, you had ${String(base)}); call get_open_document and retry`);
      }
      return { document: host.editOpenDocument(label, (d) => applyAndValidate(d, ops)) };
    },

    navigate: async (p) => {
      const screen: Screen = optOneOf(p, 'screen', SCREENS) ?? invalid(`"screen" is required: one of ${SCREENS.join(', ')}`);
      const id = optString(p, 'id');
      if ((screen === 'edit' || screen === 'print') && id === undefined) invalid(`"id" is required for the "${screen}" screen`);
      await host.navigate(screen, id);
      return { screen };
    },

    captureScreen: async () => {
      if (!host.captureScreen) throw new AgentError(ErrorCode.Unsupported, "this app can't capture its screen");
      return host.captureScreen();
    },

    savePreset: async (p) => {
      if (!host.savePreset) throw new AgentError(ErrorCode.Unsupported, "this app can't save presets");
      const labelId = reqString(p, 'labelId');
      const name = reqString(p, 'name').replace(/\s+/g, ' ').trim();
      if (!name) invalid('"name" must contain more than spaces');
      const values = optValues(p);
      const { template } = await loadLabel(host, labelId);
      const ids = new Set((template.fields ?? []).map((f) => f.id));
      const unknown = Object.keys(values).filter((k) => !ids.has(k));
      if (unknown.length) invalid(`unknown field id(s) ${unknown.join(', ')}; this label's fields: ${[...ids].join(', ') || 'none'}`);
      if (Object.keys(values).length === 0) invalid('"values" must set at least one field');
      return host.savePreset(labelId, name, values);
    },

    print: async (p) => {
      if ((p.id === undefined) === (p.template === undefined)) {
        invalid('give exactly one of "id" (a saved or bundled label) or "template"');
      }
      const values = optValues(p);
      const copies = optCopies(p);
      if (p.template === undefined) {
        const { label, template } = await loadLabel(host, reqString(p, 'id'));
        return host.confirmAndPrint({ template, values, copies, title: label.name });
      }
      const title = validateDocument(p.template).name;
      return host.confirmAndPrint({ template: p.template as Template, values, copies, title });
    },
  };

  return async (method, params) => {
    if (!Object.hasOwn(handlers, method)) {
      throw new AgentError(ErrorCode.MethodNotFound, `unknown method "${method}"; methods: ${HOST_METHODS.join(', ')}`);
    }
    if (!isObj(params)) invalid('params must be an object');
    return handlers[method as HostMethod](params);
  };
}
