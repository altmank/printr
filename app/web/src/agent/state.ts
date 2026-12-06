import { useSyncExternalStore } from 'react';
import { AgentLink, type AgentLinkState } from './link';

/** The app's one Agent link. Constructing it only reads the saved switch; nothing connects until `start`. */
export const agentLink = new AgentLink();

/** The Agent link's state (switch, phase, bridge, error), re-rendering on change. */
export function useAgentLinkState(): AgentLinkState {
  return useSyncExternalStore(agentLink.subscribe, agentLink.getState);
}
