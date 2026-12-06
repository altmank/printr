import { Component as ComponentIcon } from 'lucide-react';
import { useState } from 'react';
import type { ComponentInstance, Field } from '@p1l/core';
import { getComponent } from '@/library/catalog';
import { ComponentBrowser } from '@/pickers';
import { Button, InspectorSection, NumberField, Select, Switch, TextField } from '@/ui';
import { update } from '../../model/commands';
import { useEditorStore } from '../../model/context';
import { Caption, Row } from '../controls';
import { optionLabel, optionValue } from '../fieldIds';

type ParamValue = string | number | boolean;

/** A library component instance: which component, and its params as inputs. */
export function ComponentSection({ el }: { el: ComponentInstance }) {
  const store = useEditorStore();
  const [browsing, setBrowsing] = useState(false);
  const def = getComponent(el.ref);
  const setParam = (id: string, v: ParamValue | undefined) => {
    const params = { ...(el.params ?? {}) };
    if (v === undefined) delete params[id];
    else params[id] = v;
    update(store, [el.id], { params: Object.keys(params).length ? params : undefined }, { coalesce: `inspector:param:${el.id}:${id}`, label: 'Component setting' });
  };

  return (
    <InspectorSection title={def?.name ?? 'Component'}>
      <Button block icon={<ComponentIcon />} onClick={() => setBrowsing(true)} data-testid="inspector-component-ref">
        {`Change component (${el.ref})`}
      </Button>
      {!def && <Caption>{`“${el.ref}” isn't in the bundled library, so its settings can't be shown.`}</Caption>}
      {def?.params?.map((p) => <ParamRow key={p.id} field={p} value={el.params?.[p.id]} onChange={(v) => setParam(p.id, v)} />)}
      {def && !def.params?.length && <Caption>This component has no settings.</Caption>}
      <ComponentBrowser open={browsing} onOpenChange={setBrowsing} onPick={(ref) => update(store, [el.id], { ref, params: undefined }, { label: 'Change component' })} />
    </InspectorSection>
  );
}

function ParamRow({ field, value, onChange }: { field: Field; value: ParamValue | undefined; onChange: (v: ParamValue | undefined) => void }) {
  const testId = `inspector-component-${field.id}`;
  const label = field.label || field.id;
  switch (field.type) {
    case 'number':
    case 'counter':
      return (
        <Row testId={testId} label={label}>
          <NumberField aria-label={label} value={typeof value === 'number' ? value : (field.default ?? 0)} onChange={(v) => onChange(v)} {...(field.type === 'number' && field.unit ? { suffix: field.unit } : {})} />
        </Row>
      );
    case 'boolean':
      return (
        <Row testId={testId} label={label}>
          <Switch aria-label={label} checked={typeof value === 'boolean' ? value : (field.default ?? false)} onChange={(v) => onChange(v)} />
        </Row>
      );
    case 'choice':
      return (
        <Row testId={testId} label={label}>
          <Select
            aria-label={label}
            value={typeof value === 'string' ? value : (field.default ?? optionValue(field.options[0] ?? ''))}
            options={field.options.map((o) => ({ value: optionValue(o), label: optionLabel(o) }))}
            onChange={(e) => onChange(e.target.value)}
          />
        </Row>
      );
    default:
      return (
        <Row testId={testId} label={label}>
          <TextField
            aria-label={label}
            value={typeof value === 'string' ? value : String(value ?? '')}
            placeholder={typeof field.default === 'string' ? field.default : (field.placeholder ?? '')}
            onChange={(e) => onChange(e.target.value || undefined)}
          />
        </Row>
      );
  }
}
