import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowDown, ArrowUp, BringToFront, Group,
  SendToBack, Ungroup,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Element } from '@p1l/core';
import { IconButton, InspectorSection } from '@/ui';
import { align, distribute, group, reorder, ungroup, type AlignEdge } from '../../model/commands';
import { useEditorStore } from '../../model/context';
import s from '../panels.module.css';

const ALIGNS: { edge: AlignEdge; label: string; icon: ReactNode }[] = [
  { edge: 'left', label: 'Align left', icon: <AlignStartVertical /> },
  { edge: 'hcenter', label: 'Align centre', icon: <AlignCenterVertical /> },
  { edge: 'right', label: 'Align right', icon: <AlignEndVertical /> },
  { edge: 'top', label: 'Align top', icon: <AlignStartHorizontal /> },
  { edge: 'vcenter', label: 'Align middle', icon: <AlignCenterHorizontal /> },
  { edge: 'bottom', label: 'Align bottom', icon: <AlignEndHorizontal /> },
];

/** Align (to the label for one element, to the selection for several), distribute, stacking order, group. */
export function ArrangeSection({ els }: { els: Element[] }) {
  const store = useEditorStore();
  const many = els.length > 1;
  const canDistribute = els.length >= 3;
  const hasGroup = els.some((e) => e.type === 'group');
  const target = many ? 'selection' : 'label';
  return (
    <InspectorSection title="Arrange">
      <div className={s.iconRow} role="toolbar" aria-label={`Align to ${target}`} data-testid="inspector-arrange-align">
        {ALIGNS.map((a) => (
          <IconButton key={a.edge} size="sm" label={`${a.label} (to ${target})`} icon={a.icon} onClick={() => align(store, a.edge)} />
        ))}
        {many && (
          <>
            <IconButton
              size="sm"
              label={canDistribute ? 'Distribute horizontally' : 'Distribute horizontally (select 3 or more)'}
              icon={<AlignHorizontalDistributeCenter />}
              disabled={!canDistribute}
              onClick={() => distribute(store, 'h')}
              data-testid="inspector-arrange-distribute-h"
            />
            <IconButton
              size="sm"
              label={canDistribute ? 'Distribute vertically' : 'Distribute vertically (select 3 or more)'}
              icon={<AlignVerticalDistributeCenter />}
              disabled={!canDistribute}
              onClick={() => distribute(store, 'v')}
              data-testid="inspector-arrange-distribute-v"
            />
          </>
        )}
      </div>
      <div className={s.iconRow} role="toolbar" aria-label="Order and grouping" data-testid="inspector-arrange-order">
        <IconButton size="sm" label="Bring to front" shortcut="⇧⌘]" icon={<BringToFront />} onClick={() => reorder(store, 'front')} />
        <IconButton size="sm" label="Bring forward" shortcut="⌘]" icon={<ArrowUp />} onClick={() => reorder(store, 'forward')} />
        <IconButton size="sm" label="Send backward" shortcut="⌘[" icon={<ArrowDown />} onClick={() => reorder(store, 'backward')} />
        <IconButton size="sm" label="Send to back" shortcut="⇧⌘[" icon={<SendToBack />} onClick={() => reorder(store, 'back')} />
        {many && <IconButton size="sm" label="Group" shortcut="⌘G" icon={<Group />} onClick={() => group(store)} data-testid="inspector-arrange-group" />}
        {hasGroup && <IconButton size="sm" label="Ungroup" shortcut="⇧⌘G" icon={<Ungroup />} onClick={() => ungroup(store)} data-testid="inspector-arrange-ungroup" />}
      </div>
    </InspectorSection>
  );
}
