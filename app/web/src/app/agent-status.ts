/**
 * Who is connected over the Agent link, for the app chrome. AgentLinkMount (lazy, desktop) publishes it; the top bars
 * read it through AgentStatus without loading the agent module themselves.
 */
import { useSyncExternalStore } from 'react';

export interface AgentPeer {
  readonly name: string;
}

let peer: AgentPeer | null = null;
const listeners = new Set<() => void>();

export function setAgentPeer(next: AgentPeer | null): void {
  if (peer?.name === next?.name && !peer === !next) return;
  peer = next;
  listeners.forEach((l) => l());
}

export function getAgentPeer(): AgentPeer | null {
  return peer;
}

/** The connected agent, or null when none is. */
export function useAgentPeer(): AgentPeer | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getAgentPeer,
    () => null,
  );
}
