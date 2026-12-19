import { ArrowLeft, Plus, Puzzle, Search, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Component } from '@p1l/core';
import { catalog } from '@/library/catalog';
import { TemplateThumb } from '@/render';
import { Badge, Button, cx, EmptyState, IconButton, Kbd, Sheet, useBackHandler, useIsPhone } from '@/ui';
import type { ComponentBrowserProps } from '../types';
import s from './ComponentBrowser.module.css';
import {
  categoriesOf, categoryLabel, categoryOf, fieldCountLabel, fieldDetail, fieldTypeLabel, searchComponents, sizeMm,
  stretchLabel,
} from './model';
import { previewTemplate } from './previewTemplate';

export interface ComponentBrowserPanelProps {
  /** Called with the picked component id. */
  onPick: (componentId: string) => void;
  /** Components to browse. Default: the bundled library. */
  source?: ReadonlyMap<string, Component>;
  className?: string;
}

/** Number of grid columns as laid out right now (for arrow-key moves). */
function columnsOf(grid: HTMLElement | null): number {
  if (!grid) return 1;
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length);
}

function Card({ c, selected, focusable, onSelect, onPick }: {
  c: Component;
  selected: boolean;
  focusable: boolean;
  onSelect: () => void;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-id={c.id}
      tabIndex={focusable ? 0 : -1}
      className={cx(s.card, selected && s.cardSelected)}
      onClick={onSelect}
      onDoubleClick={onPick}
    >
      <TemplateThumb template={previewTemplate(c)} className={s.cardThumb} />
      <span className={s.cardName}>{c.name}</span>
      <span className={s.cardMeta}>
        <span className={s.cardSize}>{sizeMm(c)}</span>
        {(c.params?.length ?? 0) > 0 && (
          <Badge>
            <SlidersHorizontal aria-hidden />
            {fieldCountLabel(c)}
          </Badge>
        )}
      </span>
    </button>
  );
}

function Detail({ c, onPick, onBack }: { c: Component; onPick: () => void; onBack?: () => void }) {
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    backRef.current?.focus();
  }, []);
  const params = c.params ?? [];
  return (
    <section className={s.detail} aria-label={`${c.name} details`}>
      {onBack && (
        <div className={s.detailBar}>
          <IconButton ref={backRef} label="Back to components" icon={<ArrowLeft />} onClick={onBack} noTooltip />
          <span className={s.detailBarTitle}>{c.name}</span>
        </div>
      )}
      <div className={s.detailScroll}>
        <TemplateThumb template={previewTemplate(c)} className={s.detailThumb} eager />
        <div className={s.detailHead}>
          <h3 className={s.detailName}>{c.name}</h3>
          <span className={s.detailId}>{c.id}</span>
        </div>
        {c.description && <p className={s.detailText}>{c.description}</p>}
        <dl className={s.facts}>
          <div className={s.fact}>
            <dt>Size</dt>
            <dd>{sizeMm(c)}</dd>
          </div>
          <div className={s.fact}>
            <dt>Resize</dt>
            <dd>{stretchLabel(c)}</dd>
          </div>
          <div className={s.fact}>
            <dt>Category</dt>
            <dd>{categoryLabel(categoryOf(c))}</dd>
          </div>
        </dl>
        <h4 className={s.sectionHead}>Fields</h4>
        {params.length === 0 ? (
          <p className={s.detailMuted}>Nothing to fill in. It prints as shown.</p>
        ) : (
          <ul className={s.params}>
            {params.map((f) => {
              const detail = fieldDetail(f);
              return (
                <li key={f.id} className={s.param}>
                  <span className={s.paramTop}>
                    <span className={s.paramLabel}>
                      {f.label}
                      {f.required && <span className={s.required}> required</span>}
                    </span>
                    <span className={s.paramType}>{fieldTypeLabel(f)}</span>
                  </span>
                  {detail && <span className={s.paramDetail}>{detail}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {(c.tags?.length ?? 0) > 0 && (
          <ul className={s.tags} aria-label="Tags">
            {c.tags?.map((t) => (
              <li key={t} className={s.tag}>
                {t}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={s.detailFooter}>
        <Button variant="primary" icon={<Plus />} block onClick={onPick}>
          Insert {c.name.toLowerCase()}
        </Button>
      </div>
    </section>
  );
}

/** The browser itself (search, categories, grid, detail), without the sheet. Fills its parent's height. */
export function ComponentBrowserPanel({ onPick, source = catalog.components, className }: ComponentBrowserPanelProps) {
  const phone = useIsPhone();
  const all = useMemo(() => [...source.values()], [source]);
  const categories = useMemo(() => categoriesOf(all), [all]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const results = useMemo(() => searchComponents(all, query, category), [all, query, category]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<string | null>(null);
  const gridId = useId();

  const selected = results.find((c) => c.id === selectedId) ?? results[0] ?? null;

  const focusCard = useCallback((id: string) => {
    gridRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
  }, []);

  // Back from the phone detail view: return focus to the card it came from.
  useEffect(() => {
    if (detailOpen || !restoreFocus.current) return;
    focusCard(restoreFocus.current);
    restoreFocus.current = null;
  }, [detailOpen, focusCard]);

  const select = (c: Component) => {
    setSelectedId(c.id);
    if (phone) setDetailOpen(true);
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!selected) return;
    const i = results.indexOf(selected);
    const cols = columnsOf(gridRef.current);
    const moves: Record<string, number> = {
      ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: results.length - 1,
    };
    if (e.key === 'Enter') {
      e.preventDefault();
      onPick(selected.id);
      return;
    }
    const target = moves[e.key];
    if (target === undefined) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i - cols < 0) {
      searchRef.current?.focus();
      return;
    }
    const next = results[Math.max(0, Math.min(results.length - 1, target))];
    if (!next) return;
    setSelectedId(next.id);
    focusCard(next.id);
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && selected) {
      e.preventDefault();
      focusCard(selected.id);
    } else if (e.key === 'Enter' && selected) {
      e.preventDefault();
      onPick(selected.id);
    }
  };

  const closeDetail = () => {
    if (selected) restoreFocus.current = selected.id;
    setDetailOpen(false);
  };
  // Android back steps from the detail to the list (registered after the sheet's own handler, so it runs first).
  useBackHandler(phone && detailOpen, () => {
    closeDetail();
    return true;
  });

  if (all.length === 0) {
    return (
      <div className={cx(s.panel, s.panelEmpty, className)}>
        <EmptyState icon={<Puzzle />} title="Components are on the way">
          The library ships them soon.
        </EmptyState>
      </div>
    );
  }

  if (phone && detailOpen && selected) {
    return (
      <div className={cx(s.panel, className)}>
        <Detail
          c={selected}
          onPick={() => onPick(selected.id)}
          onBack={closeDetail}
        />
      </div>
    );
  }

  return (
    <div className={cx(s.panel, className)}>
      <div className={s.toolbar}>
        <label className={s.search}>
          <Search className={s.searchIcon} aria-hidden />
          <input
            ref={searchRef}
            autoFocus={!phone}
            type="search"
            className={s.searchInput}
            placeholder="Search arrows, warnings, dates…"
            aria-label="Search components"
            aria-controls={gridId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
          />
          {query && (
            <button type="button" className={s.searchClear} aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
              <X aria-hidden />
            </button>
          )}
        </label>
        {categories.length > 1 && (
          <div className={s.chips} role="group" aria-label="Category">
            <button type="button" className={s.chip} aria-pressed={category === null} onClick={() => setCategory(null)}>
              All <span className={s.chipCount}>{all.length}</span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={s.chip}
                aria-pressed={category === cat.id}
                onClick={() => setCategory(category === cat.id ? null : cat.id)}
              >
                {cat.label} <span className={s.chipCount}>{cat.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className={s.main}>
        {results.length === 0 ? (
          <div className={s.noResults}>
            <EmptyState
              icon={<SearchX />}
              title={query ? `Nothing matches “${query.trim()}”` : 'Nothing in this category'}
              action={
                <Button onClick={() => { setQuery(''); setCategory(null); searchRef.current?.focus(); }}>
                  Show all components
                </Button>
              }
            >
              Try a shorter word, or search all categories.
            </EmptyState>
          </div>
        ) : (
          <div
            ref={gridRef}
            id={gridId}
            className={s.grid}
            role="listbox"
            aria-label="Components"
            onKeyDown={onGridKey}
          >
            {results.map((c) => (
              <Card
                key={c.id}
                c={c}
                selected={c.id === selected?.id}
                focusable={c.id === selected?.id}
                onSelect={() => select(c)}
                onPick={() => onPick(c.id)}
              />
            ))}
          </div>
        )}
        {!phone && selected && results.length > 0 && <Detail key={selected.id} c={selected} onPick={() => onPick(selected.id)} />}
      </div>
      {!phone && results.length > 0 && (
        <p className={s.hint}>
          <Kbd>←</Kbd>
          <Kbd>→</Kbd>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to browse, <Kbd>Enter</Kbd> or double-click to insert
        </p>
      )}
    </div>
  );
}

/** Pick a library component to place on the label. Bottom sheet on phone, dialog on desktop. */
export function ComponentBrowser({ open, onOpenChange, onPick, source }: ComponentBrowserProps & { source?: ReadonlyMap<string, Component> }) {
  const pick = (id: string) => {
    onPick(id);
    onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Components" width={880}>
      <ComponentBrowserPanel onPick={pick} className={s.inSheet} {...(source ? { source } : {})} />
    </Sheet>
  );
}
