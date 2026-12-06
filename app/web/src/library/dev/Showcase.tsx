import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import type { Layout } from '@p1l/core';
import { routes } from '@/app/routes';
import { ShowcaseCard, ShowcaseGroup } from '@/dev/ShowcaseCard';
import { labelDims } from '@/render';
import { Badge, Segmented, cx, toast } from '@/ui';
import { CardCell, CardGrid } from '../browse/CardGrid';
import { LayoutThumb } from '../browse/LayoutThumb';
import { TemplateCard } from '../browse/TemplateCard';
import { catalog, type CatalogEntry } from '../catalog';
import { QuickPrintPanel } from '../quickprint';
import s from './Showcase.module.css';

/** Library cards: two of each label size in the library, interleaved so different aspects sit side by side. */
function LibraryCards() {
  const [, navigate] = useLocation();
  const picks = useMemo(() => {
    const bySize = new Map<string, CatalogEntry[]>();
    for (const e of catalog.templates) bySize.set(e.sizeKey, [...(bySize.get(e.sizeKey) ?? []), e]);
    // Two of each size, interleaved, so different aspects sit next to each other.
    const lists = [...bySize.values()].map((l) => l.slice(0, 2));
    const out: CatalogEntry[] = [];
    for (let i = 0; i < 2; i++) for (const l of lists) {
      const e = l[i];
      if (e) out.push(e);
    }
    return out;
  }, []);
  const [favs, setFavs] = useState<ReadonlySet<string>>(new Set());
  return (
    <CardGrid aria-label="Library cards">
      {picks.map((e) => {
        const dims = labelDims(e.media);
        return (
          <CardCell key={e.id}>
            <TemplateCard
              id={e.id}
              template={e.template}
              meta={`${dims.label} · ${catalog.categories.find((c) => c.id === e.category)?.name ?? 'Template'}`}
              {...(dims.experimental ? { badge: dims.custom ? 'Custom' : 'Experimental' } : {})}
              favorite={favs.has(e.id)}
              onToggleFavorite={() => setFavs((f) => (f.has(e.id) ? new Set([...f].filter((x) => x !== e.id)) : new Set([...f, e.id])))}
              onPrint={() => navigate(routes.print(e.id))}
              onEdit={() => toast('Edit opens a copy in the designer')}
              onDuplicate={() => toast(`Duplicated “${e.name}”`)}
            />
          </CardCell>
        );
      })}
    </CardGrid>
  );
}

/** Layout picker: the library's layouts with their zones, one row per label size so tall and wide never share a row. */
function LayoutPicker() {
  const groups = useMemo(() => {
    const by = new Map<string, Layout[]>();
    for (const l of catalog.layouts.values()) {
      const key = labelDims(l.media).label;
      by.set(key, [...(by.get(key) ?? []), l]);
    }
    return [...by.entries()];
  }, []);
  const [size, setSize] = useState<string>('all');
  const [picked, setPicked] = useState(groups[0]?.[1][0]?.id);
  const shown = size === 'all' ? groups : groups.filter(([k]) => k === size);
  return (
    <div className={s.stack}>
      <div className={s.filter}>
        <Segmented
          aria-label="Label size"
          value={size}
          onChange={setSize}
          options={[{ value: 'all', label: 'All sizes' }, ...groups.map(([k]) => ({ value: k, label: k }))]}
        />
      </div>
      <div role="radiogroup" aria-label="Layout" className={s.stack}>
        {shown.map(([key, layouts]) => {
          const tall = layouts[0] ? labelDims(layouts[0].media).height > labelDims(layouts[0].media).width : false;
          return (
            <section key={key} className={s.sizeGroup} aria-label={key}>
              <h3 className={s.sizeTitle}>{key}</h3>
              <div className={cx(s.layouts, tall && s.tall)}>
                {layouts.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={picked === l.id}
                    className={cx(s.layout, picked === l.id && s.picked)}
                    onClick={() => setPicked(l.id)}
                  >
                    <LayoutThumb layout={l} />
                    <span className={s.layoutName}>{l.name}</span>
                    <span className={s.layoutMeta}>{l.zones.length === 1 ? '1 zone' : `${l.zones.length} zones`}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Quick print with live preview and smart inputs, on a few templates that exercise every field type. */
function QuickPrintDemo() {
  const options = useMemo(() => {
    const want = ['kitchen', 'assets', 'shipping', 'filament'];
    return want.map((c) => catalog.templates.find((e) => e.category === c)).filter((e): e is CatalogEntry => !!e);
  }, []);
  const [id, setId] = useState(options[0]?.id ?? '');
  const entry = options.find((e) => e.id === id);
  if (!entry) return <p className={s.empty}>No templates in the library yet.</p>;
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <Segmented aria-label="Template" value={id} onChange={setId} options={options.map((e) => ({ value: e.id, label: e.name }))} />
        <Badge>Dry run</Badge>
      </div>
      <QuickPrintPanel key={entry.id} template={entry.template} templateId={entry.id} dryRun />
    </div>
  );
}

export function Showcase() {
  return (
    <ShowcaseGroup title="Library">
      <ShowcaseCard
        title="Quick print"
        note="Live preview, smart inputs (date presets, counter range, choice), copies and a Print button that says what it does. Dry run: nothing is sent to the printer."
        wide
        testId="showcase-quickprint"
      >
        <QuickPrintDemo />
      </ShowcaseCard>
      <ShowcaseCard title="Library cards" note="Every label size shares one grid without squashing; non-verified sizes carry a badge. Hover for actions; right-click for the menu." wide testId="showcase-cards">
        <LibraryCards />
      </ShowcaseCard>
      <ShowcaseCard title="Layout picker" note="Layout presets drawn with their zones, for every label size." wide testId="showcase-layouts">
        <LayoutPicker />
      </ShowcaseCard>
    </ShowcaseGroup>
  );
}
