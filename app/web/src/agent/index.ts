/** Agent link: lets `printr-mcp` on this PC drive the app. Off until the user turns it on. */
import type { AgentHost } from './host';
import { agentLink } from './state';

export type { AgentHost } from './host';
export type { AgentLinkState } from './link';
export { useAgentLinkState } from './state';

/** Attach the app to the link (connects if enabled). Idempotent; returns a function that detaches it. */
export function startAgentLink(host: AgentHost): () => void {
  agentLink.start(host);
  return () => agentLink.stop();
}

/** Turn the link on or off; remembered across launches. */
export function setAgentLinkEnabled(on: boolean): void {
  agentLink.setEnabled(on);
}

/** Drop the connection and turn the link off. */
export function disconnectAgent(): void {
  agentLink.disconnect();
}
