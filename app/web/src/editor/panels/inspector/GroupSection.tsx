import { useMemo } from 'react';
import type { GroupElement } from '@p1l/core';
import { InspectorSection } from '@/ui';
import { Caption } from '../controls';
import { usePatch } from '../hooks';
import { shared } from '../mixed';
import { StackRows } from './StackRows';

/** Groups: padding and auto-layout of their children. */
export function GroupSection({ els }: { els: GroupElement[] }) {
  const ids = useMemo(() => els.map((e) => e.id), [els]);
  const patch = usePatch(ids);
  const stack = shared(els, (e) => JSON.stringify(e.stack ?? null));
  const padding = shared(els, (e) => JSON.stringify(e.padding ?? null));
  return (
    <InspectorSection title={els.length > 1 ? `Groups (${els.length})` : 'Group'}>
      <StackRows
        section="group"
        stack={stack === null ? null : (JSON.parse(stack) ?? undefined)}
        padding={padding === null ? null : (JSON.parse(padding) ?? undefined)}
        onStack={(st) => patch({ stack: st }, 'stack', 'Group stack')}
        onPadding={(p) => patch({ padding: p }, 'padding', 'Group padding')}
      />
      {els.length === 1 && els[0] && <Caption>{`${els[0].children.length} element${els[0].children.length === 1 ? '' : 's'}. Select one in Layers to edit it.`}</Caption>}
    </InspectorSection>
  );
}
