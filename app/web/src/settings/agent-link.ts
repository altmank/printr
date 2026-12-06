import { useSyncExternalStore } from 'react';
import { DEFAULT_PORT, WS_PATH } from '@/agent/protocol';

/** What Settings needs from the agent module (p1-agent, `src/agent/index.ts`). Loaded lazily so the app builds without it. */
export interface AgentLinkState {
  enabled: boolean;
  phase: 'off' | 'connecting' | 'connected' | 'error';
  bridgeUrl: string;
  peer?: { name: string; version?: string; sessionId?: string } | undefined;
  /** Error text, or the retry countdown while `phase` is 'connecting'. */
  error?: string | undefined;
}
interface AgentModule {
  useAgentLinkState(): AgentLinkState;
  setAgentLinkEnabled(on: boolean): void;
  disconnectAgent(): void;
}

const loaders = import.meta.glob<AgentModule>('../agent/index.ts');
const load = loaders['../agent/index.ts'];

let mod: AgentModule | null = null;
let status: 'loading' | 'ready' | 'missing' = load ? 'loading' : 'missing';
const listeners = new Set<() => void>();
load?.()
  .then((m) => {
    mod = m;
    status = 'ready';
  })
  .catch(() => {
    status = 'missing';
  })
  .finally(() => listeners.forEach((l) => l()));

export const AGENT_BRIDGE_URL = `ws://localhost:${DEFAULT_PORT}${WS_PATH}`;

/**
 * The agent module once loaded, else null. Render the live part in a child that receives `mod` and calls
 * `mod.useAgentLinkState()` there, so the hook count never changes inside one component.
 */
export function useAgentModule(): { status: 'loading' | 'ready' | 'missing'; mod: AgentModule | null } {
  const st = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => status,
  );
  return { status: st, mod };
}
export type { AgentModule };
