import { ArrowDown, ArrowRight } from 'lucide-react';
import type { Insets, Stack } from '@p1l/core';
import { Segmented, Select, Switch } from '@/ui';
import { MmField, Row } from '../controls';
import { insetNumber } from '../units';

export interface StackRowsProps {
  section: 'zone' | 'group';
  /** null = mixed (several groups with different stacks). */
  stack: Stack | undefined | null;
  padding: Insets | undefined | null;
  onStack: (stack: Stack | undefined) => void;
  onPadding: (padding: number | undefined) => void;
}

/** Padding and auto-layout (stack) rows shared by zones and groups. */
export function StackRows({ section, stack, padding, onStack, onPadding }: StackRowsProps) {
  const t = (prop: string) => `inspector-${section}-${prop}`;
  const set = (p: Partial<Stack>) => stack && onStack({ ...stack, ...p });
  return (
    <>
      <Row testId={t('padding')} label="Padding">
        <MmField label="Padding" dots={padding === null ? null : insetNumber(padding)} min={0} step={0.5} onDots={(v) => onPadding(v === 0 ? undefined : v)} />
      </Row>
      <Row testId={t('stack')} label="Stack">
        <Switch
          aria-label="Stack children in a row or column"
          checked={stack === null ? false : stack !== undefined}
          onChange={(on) => onStack(on ? { direction: 'column' } : undefined)}
          label="Flow children in order"
        />
      </Row>
      {stack && (
        <>
          <Row testId={t('direction')} label="Direction">
            <Segmented
              aria-label="Stack direction"
              full
              value={stack.direction}
              onChange={(direction) => set({ direction })}
              options={[
                { value: 'column', label: 'Column', icon: <ArrowDown size={14} aria-hidden /> },
                { value: 'row', label: 'Row', icon: <ArrowRight size={14} aria-hidden /> },
              ]}
            />
          </Row>
          <Row testId={t('gap')} label="Gap">
            <MmField label="Gap between children" dots={stack.gap ?? 0} min={0} step={0.5} onDots={(gap) => set({ gap: gap === 0 ? undefined : gap })} />
          </Row>
          <Row testId={t('align')} label="Align">
            <Segmented
              aria-label="Cross-axis alignment"
              full
              value={stack.align ?? 'stretch'}
              onChange={(align) => set({ align: align === 'stretch' ? undefined : align })}
              options={[
                { value: 'start', label: 'Start' },
                { value: 'center', label: 'Mid' },
                { value: 'end', label: 'End' },
                { value: 'stretch', label: 'Fill' },
              ]}
            />
          </Row>
          <Row testId={t('justify')} label="Justify">
            <Select
              aria-label="Main-axis distribution"
              value={stack.justify ?? 'start'}
              options={[
                { value: 'start', label: 'Start' },
                { value: 'center', label: 'Centre' },
                { value: 'end', label: 'End' },
                { value: 'space-between', label: 'Space between' },
                { value: 'space-evenly', label: 'Space evenly' },
              ]}
              onChange={(e) => {
                const justify = e.target.value as NonNullable<Stack['justify']>;
                set({ justify: justify === 'start' ? undefined : justify });
              }}
            />
          </Row>
        </>
      )}
    </>
  );
}
