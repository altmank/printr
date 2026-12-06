import { Tabs } from 'radix-ui';
import { useState } from 'react';
import { FieldsPanel, InsertPanel, LayersPanel } from '../panels';
import s from './desktop.module.css';

type Tab = 'insert' | 'layers' | 'fields';

const TABS: { value: Tab; label: string }[] = [
  { value: 'insert', label: 'Insert' },
  { value: 'layers', label: 'Layers' },
  { value: 'fields', label: 'Fields' },
];

/** Left panel: Insert | Layers | Fields. */
export function LeftPanel() {
  const [tab, setTab] = useState<Tab>('insert');
  return (
    <Tabs.Root className={s.panel} value={tab} onValueChange={(v) => setTab(v as Tab)} aria-label="Panels">
      <Tabs.List className={s.tabs}>
        {TABS.map((t) => (
          <Tabs.Trigger key={t.value} value={t.value} className={s.tab} data-testid={`panel-tab-${t.value}`}>
            {t.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="insert" className={s.tabBody}>
        <InsertPanel />
      </Tabs.Content>
      <Tabs.Content value="layers" className={s.tabBody}>
        <LayersPanel />
      </Tabs.Content>
      <Tabs.Content value="fields" className={s.tabBody}>
        <FieldsPanel />
      </Tabs.Content>
    </Tabs.Root>
  );
}
