import { RotateCcw, Search, SearchX, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Button, cx, EmptyState, IconButton, Segmented, Sheet, useIsPhone, type SegmentedOption } from '@/ui';
import type { IconPickerProps } from '../types';
import { ICON_CATEGORIES, mergeHits } from './categories';
import { IconGrid } from './IconGrid';
import s from './IconPicker.module.css';
import { onIdle, prefetchAllowed } from './idle';
import { IconPreview } from './IconPreview';
import { iconSource, matchRank, normalizeQuery, parseIconId, plainSetName, shortSetName, type IconHit, type IconSetInfo } from './iconSource';
import type { GridSection } from './gridLayout';
import { loadRecents, saveRecent } from './recents';

/** Enough for every icon of every bundled set when browsing with an empty query. */
const ALL_LIMIT = 20_000;
/** Hits per category term; the chip merges them in term order. */
const TERM_LIMIT = 48;
/** A query loads the other sets once it has this many characters and has been still for LOAD_DELAY_MS. */
const MIN_LOAD_QUERY = 2;
const LOAD_DELAY_MS = 300;
/** Cell edge: 44 px touch minimum plus breathing room. */
const MIN_CELL = { phone: 52, desktop: 48 };

export interface IconPickerPanelProps {
  /** Called with `set:name` (e.g. `lucide:flame`). The panel also records it in recents. */
  onPick: (iconId: string) => void;
  /** Highlight (and start on) the icon currently on the element. */
  current?: string | undefined;
  /** Restrict to these set prefixes. Default: all bundled sets. */
  sets?: readonly string[] | undefined;
  /** Focus the search field on mount (desktop; on phones it would pop the keyboard over the grid). */
  autoFocus?: boolean | undefined;
}

type Results = { status: 'loading' } | { status: 'ready'; hits: readonly IconHit[] } | { status: 'error' };

/** Search, category chips, set filter, windowed grid and print preview. Fills its container. */
export function IconPickerPanel({ onPick, current, sets, autoFocus }: IconPickerPanelProps) {
  const phone = useIsPhone();
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [setInfos, setSetInfos] = useState<readonly IconSetInfo[]>([]);
  const [setFilter, setSetFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [recents, setRecents] = useState<string[]>(loadRecents);
  const [results, setResults] = useState<Results>({ status: 'loading' });
  const [activeIndex, setActiveIndex] = useState(-1);
  const [attempt, setAttempt] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const settledQuery = useSettled(query.trim(), LOAD_DELAY_MS);
  const loaded = useSyncExternalStore(iconSource.subscribeLoadedSets, iconSource.loadedSets);

  const allowed = useMemo(() => (sets ? new Set(sets) : null), [sets]);
  const available = useMemo(() => setInfos.filter((i) => !allowed || allowed.has(i.prefix)), [setInfos, allowed]);

  useEffect(() => {
    let live = true;
    void iconSource.listIconSets().then(
      (infos) => live && setSetInfos(infos),
      () => {
        if (!live) return;
        setSetInfos([]);
        setResults({ status: 'error' });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  // Sets load on demand (Tabler and MDI are megabytes of JSON). The first set always loads; the others when the user
  // picks their chip, types a real query, pastes one of their ids, or the element already uses one of their icons.
  const pasted = parseIconId(deferredQuery.trim());
  const idQuery = pasted && available.some((i) => i.prefix === pasted.set) ? pasted : null;
  const idSet = idQuery?.set ?? null;
  const idName = idQuery?.name ?? null;
  const targetSets = useMemo(
    () => (idSet ? [idSet] : setFilter !== 'all' ? [setFilter] : available.map((i) => i.prefix)),
    [idSet, setFilter, available],
  );
  const wantedSets = useMemo(() => {
    const want = new Set<string>();
    const first = available[0]?.prefix;
    if (first) want.add(first);
    const currentSet = current ? parseIconId(current)?.set : undefined;
    if (currentSet && available.some((i) => i.prefix === currentSet)) want.add(currentSet);
    if (idSet || setFilter !== 'all' || normalizeQuery(settledQuery).length >= MIN_LOAD_QUERY) {
      for (const p of targetSets) want.add(p);
    }
    return want;
  }, [available, current, idSet, setFilter, settledQuery, targetSets]);

  useEffect(() => {
    for (const p of wantedSets) if (!loaded.has(p)) iconSource.loadIconSet(p).catch(() => setResults({ status: 'error' }));
  }, [wantedSets, loaded]);

  // Prefetch the rest one set at a time when the browser is idle, except on Android or with data saver on.
  const firstLoaded = !!available[0] && loaded.has(available[0].prefix);
  useEffect(() => {
    const next = available.find((i) => !loaded.has(i.prefix));
    if (!firstLoaded || !next || !prefetchAllowed()) return;
    return onIdle(() => void iconSource.loadIconSet(next.prefix).catch(() => undefined));
  }, [available, loaded, firstLoaded]);

  /** Target sets still loading: shown as "Loading Tabler…", and they hold off the empty state. */
  const pendingSets = targetSets.filter((p) => wantedSets.has(p) && !loaded.has(p));
  const searchSets = useMemo(() => targetSets.filter((p) => loaded.has(p)), [targetSets, loaded]);

  // Search the loaded sets; each set that finishes loading re-runs it, so its icons merge in.
  // A category runs its terms and merges them; a query on top of a category filters that list.
  // A pasted id (`mdi:pipe-wrench`) searches its name within its own set.
  useEffect(() => {
    if (available.length === 0) return;
    let live = true;
    const options = (limit: number) => ({ sets: searchSets, limit });
    const cat = ICON_CATEGORIES.find((c) => c.id === category);
    const q = normalizeQuery(deferredQuery);
    const run: Promise<readonly IconHit[]> =
      searchSets.length === 0
        ? Promise.resolve([])
        : cat
          ? Promise.all(cat.terms.map((t) => iconSource.searchIcons(t, options(TERM_LIMIT)))).then((lists) => {
              const merged = mergeHits(lists);
              return q ? merged.filter((h) => matchRank(h.name, q) > 0) : merged;
            })
          : iconSource.searchIcons(idName ?? deferredQuery, options(ALL_LIMIT));
    setResults((r) => (r.status === 'ready' ? r : { status: 'loading' }));
    run.then(
      (hits) => live && setResults({ status: 'ready', hits }),
      () => live && setResults({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [deferredQuery, category, searchSets, available, idName, attempt]);

  const sections = useMemo<GridSection[]>(() => {
    if (results.status !== 'ready') return [];
    const ids = results.hits.map((h) => h.id);
    const browsing = !deferredQuery.trim() && !category;
    const recentIds = browsing
      ? recents.filter((id) => {
          const set = parseIconId(id)?.set;
          return !!set && (!allowed || allowed.has(set)) && (setFilter === 'all' || set === setFilter);
        })
      : [];
    if (recentIds.length === 0) return [{ key: 'results', ids }];
    return [
      { key: 'recent', label: 'Recent', ids: recentIds },
      { key: 'results', label: 'All icons', ids },
    ];
  }, [results, deferredQuery, category, recents, allowed, setFilter]);

  const flat = useMemo(() => sections.flatMap((x) => x.ids), [sections]);
  const resultCount = results.status === 'ready' ? results.hits.length : 0;

  // New results: start on the current icon if it is listed, else the first icon of a loaded set, else none (starting
  // on a recent whose set isn't loaded would fetch the whole set for the preview).
  useEffect(() => {
    const at = current ? flat.indexOf(current) : -1;
    const firstReady = flat.findIndex((id) => loaded.has(parseIconId(id)?.set ?? ''));
    setActiveIndex(at >= 0 ? at : firstReady);
    // `loaded` is left out on purpose: a set finishing loading must not move the user's cell
  }, [flat, current]);

  const activeId = flat[activeIndex];
  // The phone strip is narrow: `MDI` there, `Material Design` in the desktop pane.
  const setNames = useMemo(
    () => new Map(setInfos.map((i) => [i.prefix, phone ? shortSetName(i.name) : plainSetName(i.name)])),
    [setInfos, phone],
  );

  const pick = (id: string) => {
    setRecents(saveRecent(id));
    onPick(id);
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && flat.length > 0) {
      e.preventDefault();
      gridRef.current?.focus();
    } else if (e.key === 'Enter' && activeId) {
      e.preventDefault();
      pick(activeId);
    }
  };

  const setOptions: SegmentedOption<string>[] = [
    { value: 'all', label: 'All' },
    ...available.map((i) => ({ value: i.prefix, label: shortSetName(i.name) })),
  ];

  const empty = results.status === 'ready' && flat.length === 0 && pendingSets.length === 0;
  // A recent from a set that isn't loaded shows its set's initials instead of fetching the whole set.
  const deferredLabel = useMemo(() => {
    const short = new Map(setInfos.map((i) => [i.prefix, shortSetName(i.name)]));
    return (id: string) => {
      const set = parseIconId(id)?.set;
      return set && !loaded.has(set) ? (short.get(set) ?? set) : null;
    };
  }, [setInfos, loaded]);
  const broaden = setFilter !== 'all'
    ? { label: 'Search all sets', run: () => setSetFilter('all') }
    : category
      ? { label: 'Search all categories', run: () => setCategory(null) }
      : { label: 'Clear search', run: () => setQuery('') };

  return (
    <div className={cx(s.panel, phone ? s.panelPhone : s.panelDesktop)}>
      <div className={s.main}>
        <div className={s.toolbar}>
          <label className={s.search}>
            <Search className={s.searchIcon} aria-hidden />
            <input
              ref={searchRef}
              type="search"
              className={s.searchInput}
              placeholder="Search icons, e.g. flame, pipe, arrow"
              aria-label="Search icons"
              value={query}
              autoFocus={autoFocus}
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
            />
            {query && (
              <IconButton
                label="Clear search"
                icon={<X />}
                size="sm"
                noTooltip
                className={s.searchClear}
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
              />
            )}
          </label>
          {available.length > 1 && (
            <Segmented aria-label="Icon set" value={setFilter} options={setOptions} onChange={setSetFilter} className={s.setFilter} />
          )}
        </div>

        <div className={s.chips} role="group" aria-label="Categories">
          {ICON_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={s.chip}
              aria-pressed={category === c.id}
              onClick={() => setCategory((x) => (x === c.id ? null : c.id))}
            >
              {c.label}
            </button>
          ))}
        </div>

        <p className={s.status} aria-live="polite">
          {results.status === 'loading' && 'Loading icons…'}
          {results.status === 'ready' && `${resultCount.toLocaleString()} ${resultCount === 1 ? 'icon' : 'icons'}`}
          {pendingSets.length > 0 && (
            <span className={s.statusLoading}>
              <span className={s.spinner} aria-hidden />
              Loading {pendingSets.map((p) => setNames.get(p) ?? p).join(', ')}…
            </span>
          )}
        </p>

        <div className={s.gridWrap}>
          {results.status === 'error' ? (
            <EmptyState
              icon={<SearchX />}
              title="Icons couldn't load"
              action={<Button icon={<RotateCcw />} onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
            >
              The icon library didn't respond. Try again in a moment.
            </EmptyState>
          ) : empty ? (
            <EmptyState icon={<SearchX />} title={`No icons for '${query.trim() || ICON_CATEGORIES.find((c) => c.id === category)?.label}'`} action={<Button onClick={broaden.run}>{broaden.label}</Button>}>
              Check the spelling, try a shorter word (“drop” instead of “droplets”), or browse a category.
            </EmptyState>
          ) : (
            <IconGrid
              ref={gridRef}
              sections={sections}
              activeIndex={activeIndex}
              onActiveChange={setActiveIndex}
              onPick={pick}
              current={current}
              minCell={phone ? MIN_CELL.phone : MIN_CELL.desktop}
              tapToPick={phone}
              deferredLabel={deferredLabel}
              aria-label={query.trim() ? `Icons matching ${query.trim()}` : 'Icons'}
            />
          )}
        </div>
      </div>

      <IconPreview
        iconId={activeId}
        setName={activeId ? setNames.get(parseIconId(activeId)?.set ?? '') : undefined}
        onInsert={pick}
        layout={phone ? 'strip' : 'pane'}
      />

      {available.length > 0 && (
        <p className={s.licence}>
          Icon licences:{' '}
          {available.map((i, n) => (
            <span key={i.prefix} className={s.licenceItem}>
              {n > 0 && ' · '}
              {plainSetName(i.name)} {i.license}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Icon picker in a `Sheet`: bottom sheet on phones, dialog on desktop. Picking closes it. */
export function IconPicker({ open, onOpenChange, onPick, current, sets }: IconPickerProps) {
  const phone = useIsPhone();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Insert icon" width={760} snapPoints={[1]}>
      <div className={cx(s.sheetBody, phone && s.sheetBodyPhone)}>
        <IconPickerPanel
          current={current}
          sets={sets}
          autoFocus={!phone}
          onPick={(id) => {
            onPick(id);
            onOpenChange(false);
          }}
        />
      </div>
    </Sheet>
  );
}

/** `value` once it has stopped changing for `delay` ms. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return settled;
}
