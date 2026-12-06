import { Tooltip as T } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';
import s from './Tooltip.module.css';

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <T.Provider delayDuration={500} skipDelayDuration={300}>
      {children}
    </T.Provider>
  );
}

export interface TooltipProps {
  content: ReactNode;
  shortcut?: string | undefined;
  side?: 'top' | 'right' | 'bottom' | 'left' | undefined;
  children: ReactElement;
}

export function Tooltip({ content, shortcut, side = 'bottom', children }: TooltipProps) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content className={s.content} side={side} sideOffset={6} collisionPadding={8}>
          {content}
          {shortcut && <span className={s.kbd}>{shortcut}</span>}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
