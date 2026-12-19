/**
 * "Agent connected" in the app chrome: a small icon button next to the printer chip, shown only while an agent is
 * connected. It sits in the top bar, so it never covers the screen; a click opens Settings › Agent link.
 */
import { Bot } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { Tooltip } from '@/ui';
import { useAgentPeer } from './agent-status';
import s from './AgentStatus.module.css';

/** Settings loads lazily: wait up to ~1 s for its Agent link section, then bring it into view. */
function revealAgentSettings(triesLeft = 30) {
  const section = document.querySelector('section[aria-label="Agent link"]');
  if (section) section.scrollIntoView({ block: 'start', behavior: 'smooth' });
  else if (triesLeft > 0) requestAnimationFrame(() => revealAgentSettings(triesLeft - 1));
}

export function AgentStatus() {
  const peer = useAgentPeer();
  const [location, navigate] = useLocation();
  if (!peer) return null;
  return (
    <Tooltip content={`Agent connected · ${peer.name}`}>
      <button
        type="button"
        className={s.status}
        aria-label={`Agent connected: ${peer.name}. Open agent settings`}
        onClick={() => {
          if (location !== routes.settings) navigate(routes.settings);
          requestAnimationFrame(() => revealAgentSettings());
        }}
      >
        <Bot aria-hidden />
        <span className={s.dot} aria-hidden />
      </button>
    </Tooltip>
  );
}
