import { Download, History, MoreHorizontal, Plus, SearchX, Star, Tag, Upload } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import type { Catalog } from '@/library/catalog';
import { exportLabelsToFile, labelStore, useAllPresets, useFavorites, useRecents, useStoreReady } from '@/library/store';
import { AgentStatus } from '@/app/AgentStatus';
import { PrinterChip } from '@/printer';
import { Button, EmptyState, IconButton, Menu, toast, useIsPhone } from '@/ui';
import { CardCell, CardGrid } from './CardGrid';
import { CategoryChips } from './CategoryChips';
import type { LibraryItem } from './filter';
import { setHomeView, useHomeView } from './homeView';
import { dragHasFiles, importDropped, runImport } from './importFlow';
import { LibraryCard } from './LibraryCard';
import { LibraryShell } from './LibraryShell';
import { PresetCard } from './PresetCard';
import { SearchField, useSearchHotkeys } from './SearchField';
import { Hint, Section } from './Section';
import { StartPair } from './StartPair';
import { useLibrarySearch, useLibraryView, useSavedItems, type LibraryView } from './useLibrarySearch';
import s from './HomeScreen.module.css';

/** How many saved labels the Library overview shows before "See all". */
const MY_LABELS_PREVIEW = 8;

/**
 * The first-run "Popular" row: featured templates by `order`; with none featured, the first template of each of the
 * first six categories.
 */
function popularOf({ catalog, bundledItems }: LibraryView): readonly LibraryItem[] {
  const byId = new Map(bundledItems.map((i) => [i.id, i]));
  const featured = catalog.templates.filter((e) => e.featured).sort((a, b) => a.order - b.order);
  const picks = featured.length
    ? featured.map((e) => e.id)
    : catalog.categories.slice(0, 6).flatMap((c) => catalog.templates.find((e) => e.category === c.id)?.id ?? []);
  return picks.flatMap((id) => byId.get(id) ?? []);
}

function templateGroups(groups: ReturnType<typeof groupByCategory>) {
  if (groups.length === 0) return null;
  return (
    <div className={s.templates}>
      <h2 className={s.groupTitle}>Templates</h2>
      {groups.map((g) => (
        <Section key={g.id || 'other'} title={g.name} count={g.items.length} level="sub">
          <Grid items={g.items} label={g.name} />
        </Section>
      ))}
    </div>
  );
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Bundled templates grouped by catalog category (catalog order), uncategorised ones last. */
function groupByCategory(catalog: Catalog, items: readonly LibraryItem[]): { id: string; name: string; items: LibraryItem[] }[] {
  const groups = catalog.categories.map((c) => ({ id: c.id, name: c.name, items: items.filter((i) => i.category === c.id) }));
  const known = new Set(catalog.categories.map((c) => c.id));
  const other = items.filter((i) => !i.category || !known.has(i.category));
  if (other.length) groups.push({ id: '', name: 'More templates', items: other });
  return groups.filter((g) => g.items.length > 0);
}

function Grid({ items, label, row, context }: { items: readonly LibraryItem[]; label: string; row?: boolean; context?: 'recent' }) {
  return (
    <CardGrid variant={row ? 'row' : 'grid'} aria-label={label}>
      {items.map((it) => (
        <CardCell key={it.id}>
          <LibraryCard item={it} context={context} />
        </CardCell>
      ))}
    </CardGrid>
  );
}

/**
 * Home / Library: search, category chips and the label shelves (Recent, Favorites, My labels, Templates).
 * A query or category turns the page into one results grid. The sidebar (desktop) or bottom nav (phone) switches
 * between the whole library, My labels and the template gallery.
 */
export function HomeScreen() {
  const view = useLibraryView();
  const { catalog, bundledItems, categoryNames, categoryCounts } = view;
  const popular = useMemo(() => popularOf(view), [view]);
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const phone = useIsPhone();
  const [, navigate] = useLocation();
  const { section, category, query } = useHomeView();
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchHotkeys(searchRef);

  const ready = useStoreReady();
  const saved = useSavedItems();
  const recentIds = useRecents(12);
  const favoriteIds = useFavorites();
  const allPresets = useAllPresets();
  const pinned = useMemo(() => allPresets.filter((p) => p.favorite && labelStore.resolveTemplate(p.templateId)), [allPresets]);
  const found = useLibrarySearch(query, category);

  const byId = useMemo(() => {
    const m = new Map<string, LibraryItem>();
    for (const it of bundledItems) m.set(it.id, it);
    for (const it of saved) m.set(it.id, it);
    return m;
  }, [bundledItems, saved]);
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);

  const setQuery = (q: string) => setHomeView({ query: q });
  const setCategory = (c: string | undefined) => setHomeView({ category: c, ...(section === 'mine' ? { section: 'library' } : {}) });
  const clearFilters = () => setHomeView({ query: '', category: undefined });

  const importLabels = runImport;
  const exportAll = async () => {
    try {
      if ((await exportLabelsToFile()) === 'saved') toast.success(saved.length === 1 ? 'Exported 1 label' : `Exported ${saved.length} labels`);
    } catch (e) {
      toast.error('Export failed', { description: errorText(e) });
    }
  };
  const myMenu = (
    <Menu
      align="end"
      trigger={<IconButton label="My labels options" icon={<MoreHorizontal />} size={phone ? 'md' : 'sm'} />}
      items={[
        { label: 'Import labels…', icon: <Upload />, onSelect: () => void importLabels() },
        { label: 'Export all…', icon: <Download />, disabled: saved.length === 0, onSelect: () => void exportAll() },
      ]}
    />
  );
  const newLabel = () => navigate(routes.newLabel);
  const myLabels = (
    <Section
      title="My labels"
      count={saved.length}
      action={
        <>
          {saved.length > MY_LABELS_PREVIEW && (
            <Button variant="ghost" size="sm" onClick={() => setHomeView({ section: 'mine' })}>See all</Button>
          )}
          {myMenu}
        </>
      }
    >
      <Grid items={saved.slice(0, MY_LABELS_PREVIEW)} label="My labels" />
    </Section>
  );

  const searching = query.trim() !== '' || !!category;
  const title =
    section === 'mine' ? 'My labels' : category ? (categoryNames.get(category) ?? 'Templates') : section === 'templates' ? 'Templates' : 'Print a label';
  const subtitle =
    section === 'mine'
      ? 'Saved on this device. Tap one to print it again.'
      : category
        ? catalog.categories.find((c) => c.id === category)?.description
        : section === 'templates'
          ? 'Ready-made labels. Print one as is, or copy it to make it yours.'
          : 'Pick a label, fill it in, print. Labels you make are kept here.';

  const search = (
    <SearchField
      ref={searchRef}
      value={query}
      onChange={setQuery}
      placeholder={section === 'mine' ? 'Search my labels' : 'Search labels and templates'}
      hint={!phone}
      size={phone ? 'lg' : 'md'}
      className={s.search}
    />
  );

  let body: ReactNode;
  if (section === 'mine') {
    const items = found.saved;
    body = !ready ? null : saved.length === 0 ? (
      <EmptyState
        icon={<Tag />}
        title="No labels of your own yet"
        action={
          <div className={s.emptyActions}>
            <Button variant="primary" icon={<Plus />} onClick={newLabel}>New label</Button>
            <Button variant="secondary" icon={<Upload />} onClick={() => void importLabels()}>Import…</Button>
          </div>
        }
      >
        Start from a template or a blank label. Everything you make is saved here, on this device.
      </EmptyState>
    ) : items.length === 0 ? (
      <NoMatch query={query} onClear={clearFilters} />
    ) : (
      <Section title={searching ? 'Matches' : 'All labels'} count={items.length} action={myMenu}>
        <Grid items={items} label="My labels" />
      </Section>
    );
  } else if (searching) {
    const total = found.templates.length + (ready ? found.saved.length : 0);
    body =
      total === 0 ? (
        <NoMatch query={query} onClear={clearFilters} />
      ) : (
        <>
          {ready && found.saved.length > 0 && (
            <Section title="My labels" count={found.saved.length}>
              <Grid items={found.saved} label="Matching labels" />
            </Section>
          )}
          {found.templates.length > 0 && (
            <Section title="Templates" count={found.templates.length}>
              <Grid items={found.templates} label="Matching templates" />
            </Section>
          )}
        </>
      );
  } else if (section === 'templates') {
    body = groupByCategory(catalog, bundledItems).map((g) => (
      <Section key={g.id || 'other'} title={g.name} count={g.items.length}>
        <Grid items={g.items} label={g.name} />
      </Section>
    ));
  } else {
    const recents = pick(recentIds);
    const favorites = pick(favoriteIds);
    const groups = groupByCategory(catalog, bundledItems);
    // First run (nothing printed or starred yet): one slim hint, then real labels above the fold.
    const firstRun = ready && recents.length === 0 && favorites.length === 0 && pinned.length === 0;
    body = firstRun ? (
      <>
        {popular.length > 0 && (
          <Section title="Popular">
            <Grid items={popular} label="Popular templates" row />
          </Section>
        )}
        <StartPair templateCount={catalog.templates.length} onNew={newLabel} onBrowse={() => setHomeView({ section: 'templates' })} />
        {saved.length > 0 && myLabels}
        {templateGroups(groups)}
      </>
    ) : (
      <>
        {ready && (
          <Section title="Recent">
            {recents.length ? (
              <Grid items={recents} label="Recent" row context="recent" />
            ) : (
              <Hint icon={<History />}>Labels you print show up here for one-tap reprints.</Hint>
            )}
          </Section>
        )}
        {ready && (
          <Section title="Favorites" count={favorites.length + pinned.length || undefined}>
            {favorites.length || pinned.length ? (
              <CardGrid variant="row" aria-label="Favorites">
                {pinned.map((p) => (
                  <CardCell key={p.id}>
                    <PresetCard preset={p} />
                  </CardCell>
                ))}
                {favorites.map((it) => (
                  <CardCell key={it.id}>
                    <LibraryCard item={it} />
                  </CardCell>
                ))}
              </CardGrid>
            ) : (
              <Hint icon={<Star />}>
                {phone ? 'Long-press a label and choose Favorite to keep it here.' : 'Star a label to keep it here.'}
              </Hint>
            )}
          </Section>
        )}
        {ready && saved.length > 0 && myLabels}
        {templateGroups(groups)}
      </>
    );
  }

  // Desktop filters by category in the sidebar; the chips are the phone's way in.
  const chips = phone && section !== 'mine' && catalog.categories.length > 0 && (
    <CategoryChips categories={catalog.categories} value={category} onChange={setCategory} counts={categoryCounts} scroll={phone} />
  );

  return (
    <LibraryShell place={section} topbar={!phone && search}>
      <div
        className={s.page}
        onDragEnter={(e) => {
          if (!dragHasFiles(e.dataTransfer)) return;
          dragDepth.current++;
          setDropping(true);
        }}
        onDragOver={(e) => {
          if (!dragHasFiles(e.dataTransfer)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDropping(false);
        }}
        onDrop={(e) => {
          if (!dragHasFiles(e.dataTransfer)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDropping(false);
          void importDropped([...e.dataTransfer.files].map((f) => ({ name: f.name, blob: f })));
        }}
      >
        {dropping && (
          <div className={s.drop} aria-hidden>
            <Upload />
            <span>Drop label files to add them to My labels</span>
          </div>
        )}
        <header className={s.hero}>
          <div className={s.heroTop}>
            <div className={s.heroText}>
              <h1 className={s.title}>{title}</h1>
              {subtitle && !phone && <p className={s.subtitle}>{subtitle}</p>}
            </div>
            {phone && (
              <span className={s.heroChips}>
                <AgentStatus />
                <PrinterChip />
              </span>
            )}
          </div>
          {phone && search}
          {chips}
        </header>
        <div className={s.sections}>{body}</div>
      </div>
    </LibraryShell>
  );
}

function NoMatch({ query, onClear }: { query: string; onClear: () => void }) {
  const q = query.trim();
  return (
    <EmptyState
      icon={<SearchX />}
      title={q ? `Nothing matches “${q}”` : 'Nothing in this category yet'}
      action={<Button variant="secondary" onClick={onClear}>Clear search</Button>}
    >
      Try another word, or start a new label from scratch.
    </EmptyState>
  );
}
