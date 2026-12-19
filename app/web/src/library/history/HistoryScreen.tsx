/**
 * `#/history`: every print, newest first, grouped by day. A row prints again in one step (print sheet), or opens
 * Quick print pre-filled ("Edit first"), saves its values as a preset, opens a copy in the designer, or goes away.
 * Long histories render a page at a time (more load as the end scrolls into view).
 */
import {
  BookmarkPlus, Bot, History as HistoryIcon, MoreHorizontal, PencilLine, Printer, SearchX, SquarePen, Trash2,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { setSettings, useSettings } from '@/app/settings';
import { labelStore, printHistory, usePresets, useHistory, type HistoryEntry } from '@/library/store';
import { PresetNameDialog, savePreset } from '@/library/quickprint/presetActions';
import { suggestPresetName } from '@/library/quickprint/values';
import { labelDims, TemplateThumb } from '@/render';
import { Button, Dialog, EmptyState, IconButton, Menu, Sheet, cx, toast, useIsPhone, type MenuEntry } from '@/ui';
import { LibraryShell } from '../browse/LibraryShell';
import { SearchField, useSearchHotkeys } from '../browse/SearchField';
import { useHistoryActions } from './actions';
import { filterHistory, groupByDay, presetTarget, rowValues } from './historyView';
import s from './HistoryScreen.module.css';

const PAGE = 60;

function useHistoryReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void printHistory.ready.then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

const timeOf = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function HistoryScreen() {
  const phone = useIsPhone();
  const [, navigate] = useLocation();
  const ready = useHistoryReady();
  const entries = useHistory();
  const { printHistory: keeping } = useSettings();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState<HistoryEntry | null>(null);
  const [clearing, setClearing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchHotkeys(searchRef);

  useEffect(() => setLimit(PAGE), [query]);
  const found = useMemo(() => filterHistory(entries, query), [entries, query]);
  const shown = found.slice(0, limit);
  const groups = groupByDay(shown, Date.now());

  // Load the next page when the end comes into view.
  const more = useRef<HTMLDivElement>(null);
  const hasMore = found.length > shown.length;
  useEffect(() => {
    const el = more.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setLimit((n) => n + PAGE), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, shown.length]);

  const search = (
    <SearchField
      ref={searchRef}
      value={query}
      onChange={setQuery}
      placeholder="Search names and values"
      hint={!phone}
      size={phone ? 'lg' : 'md'}
      className={s.search}
    />
  );

  const clearButton = entries.length > 0 && (
    <Button variant="ghost" size="sm" icon={<Trash2 />} onClick={() => setClearing(true)}>
      Clear history
    </Button>
  );

  let body;
  if (!ready) body = null;
  else if (entries.length === 0)
    body = keeping ? (
      <EmptyState
        icon={<HistoryIcon />}
        title="Nothing printed yet"
        action={
          <Button variant="primary" icon={<Printer />} onClick={() => navigate(routes.home)}>
            Print a label
          </Button>
        }
      >
        Every label you print shows up here, ready to print again or to save as a preset.
      </EmptyState>
    ) : (
      <EmptyState
        icon={<HistoryIcon />}
        title="Print history is off"
        action={
          <Button variant="primary" onClick={() => setSettings({ printHistory: true })}>
            Keep print history
          </Button>
        }
      >
        Turn it on to keep every label you print, ready to print again.
      </EmptyState>
    );
  else if (found.length === 0)
    body = (
      <EmptyState icon={<SearchX />} title={`Nothing matches “${query.trim()}”`} action={<Button onClick={() => setQuery('')}>Clear search</Button>}>
        Search looks at label names and the values you printed.
      </EmptyState>
    );
  else
    body = (
      <>
        {groups.map((g) => (
          <section key={g.key} className={s.day} aria-label={g.title}>
            <h2 className={s.dayTitle}>
              {g.title}
              <span className={s.dayCount}>{g.entries.length}</span>
            </h2>
            <ul className={s.list}>
              {g.entries.map((e) => (
                <HistoryRow key={e.id} entry={e} phone={phone} onSavePreset={setSaving} />
              ))}
            </ul>
          </section>
        ))}
        {hasMore && (
          <div ref={more} className={s.more}>
            <Button variant="ghost" onClick={() => setLimit((n) => n + PAGE)}>
              Show more
            </Button>
          </div>
        )}
      </>
    );

  return (
    <LibraryShell place="history" topbar={!phone && search}>
      <div className={s.page}>
        <header className={s.hero}>
          <div className={s.heroTop}>
            <div className={s.heroText}>
              <h1 className={s.title}>History</h1>
              {!phone && <p className={s.subtitle}>Every label you print, newest first. Print one again, or keep its values as a preset.</p>}
            </div>
            {clearButton}
          </div>
          {phone && entries.length > 0 && search}
          {ready && !keeping && entries.length > 0 && (
            <p className={s.off}>
              History is off: new prints aren’t kept.
              <Button variant="ghost" size="sm" onClick={() => setSettings({ printHistory: true })}>
                Turn on
              </Button>
            </p>
          )}
        </header>
        <div className={s.body}>{body}</div>
      </div>
      {saving && <SavePresetDialog entry={saving} onClose={() => setSaving(null)} />}
      <Dialog
        open={clearing}
        onOpenChange={setClearing}
        title="Clear print history?"
        description={`Removes ${entries.length === 1 ? 'the one print' : `all ${entries.length} prints`} from this device. Your labels and presets stay.`}
        width={420}
        footer={
          <>
            <Button onClick={() => setClearing(false)}>Cancel</Button>
            <Button
              variant="danger"
              icon={<Trash2 />}
              onClick={() => {
                setClearing(false);
                void printHistory.clear().then(() => toast('Print history cleared'));
              }}
            >
              Clear history
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </LibraryShell>
  );
}

/** "Save as preset" from a history entry: named from the label and its values, saved against the label as it is now. */
function SavePresetDialog({ entry, onClose }: { entry: HistoryEntry; onClose: () => void }) {
  const target = presetTarget(entry, labelStore.resolveTemplate);
  const others = usePresets(target?.templateId);
  if (!target) return null;
  return (
    <PresetNameDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Save as preset"
      initial={suggestPresetName(target.template.name, target.template, target.values)}
      others={others}
      onSubmit={(name) => void savePreset(target.templateId, name, target.values)}
    />
  );
}

const HistoryRow = memo(function HistoryRow({
  entry: e, phone, onSavePreset,
}: {
  entry: HistoryEntry;
  phone: boolean;
  onSavePreset: (e: HistoryEntry) => void;
}) {
  const actions = useHistoryActions();
  const [sheet, setSheet] = useState(false);
  const dims = labelDims(e.stock?.media ?? e.template.media);
  const values = rowValues(e);
  const canPreset = !!presetTarget(e, labelStore.resolveTemplate);
  const presetHint = canPreset ? undefined : e.labelId ? 'The label no longer exists' : 'Printed without a saved label';
  const meta = [timeOf(e.printedAt), `${e.copies} label${e.copies === 1 ? '' : 's'}`, e.stock?.label].filter(Boolean).join(' · ');

  const entries: MenuEntry[] = [
    { label: 'Print again', icon: <Printer />, onSelect: () => actions.printAgain(e) },
    { label: 'Edit first', icon: <PencilLine />, onSelect: () => actions.editFirst(e) },
    { label: 'Save as preset…', icon: <BookmarkPlus />, disabled: !canPreset, onSelect: () => onSavePreset(e) },
    { label: 'Open in designer', icon: <SquarePen />, onSelect: () => void actions.openInDesigner(e) },
    'separator',
    { label: 'Delete from history', icon: <Trash2 />, danger: true, onSelect: () => void actions.remove(e) },
  ];

  return (
    <li className={s.row}>
      <button
        type="button"
        className={s.main}
        aria-label={`Print again: ${e.name}${values ? `, ${values}` : ''}, ${meta}`}
        onClick={() => actions.printAgain(e)}
      >
        <span className={s.thumb}>
          <span className={s.fit}>
            <span className={s.paper} style={{ '--ar': dims.width / dims.height } as CSSProperties}>
              <TemplateThumb template={e.template} values={e.values} media={e.stock?.media} />
            </span>
          </span>
        </span>
        <span className={s.text}>
          <span className={s.name}>
            {e.name}
            {e.via === 'agent' && (
              <span className={s.via} title="Printed by an agent">
                <Bot aria-hidden />
              </span>
            )}
          </span>
          {values && <span className={s.values}>{values}</span>}
          <span className={s.meta}>{meta}</span>
        </span>
      </button>
      {phone ? (
        <>
          <IconButton className={s.moreBtn} label={`Actions for ${e.name}`} icon={<MoreHorizontal />} onClick={() => setSheet(true)} />
          <Sheet open={sheet} onOpenChange={setSheet} title={e.name} description={[values, meta].filter(Boolean).join(' · ')}>
            <div className={s.sheetList} role="menu">
              {entries.map((it, i) =>
                it === 'separator' ? (
                  <hr key={i} className={s.sheetSep} />
                ) : 'heading' in it ? null : (
                  <button
                    key={i}
                    type="button"
                    role="menuitem"
                    className={cx(s.sheetItem, it.danger && s.sheetDanger)}
                    disabled={it.disabled}
                    onClick={() => {
                      setSheet(false);
                      it.onSelect();
                    }}
                  >
                    {it.icon}
                    <span>{it.label}</span>
                    {it.disabled && it.label.startsWith('Save') && presetHint && <span className={s.sheetHint}>{presetHint}</span>}
                  </button>
                ),
              )}
            </div>
          </Sheet>
        </>
      ) : (
        <div className={s.actions}>
          <Button size="sm" icon={<Printer />} onClick={() => actions.printAgain(e)}>
            Print again
          </Button>
          <Button size="sm" variant="ghost" icon={<PencilLine />} onClick={() => actions.editFirst(e)}>
            Edit first
          </Button>
          <Button size="sm" variant="ghost" icon={<BookmarkPlus />} disabled={!canPreset} title={presetHint} onClick={() => onSavePreset(e)}>
            Save as preset
          </Button>
          <Menu
            trigger={<IconButton size="sm" label="More" icon={<MoreHorizontal />} />}
            items={[entries[3]!, 'separator', entries[5]!]}
          />
        </div>
      )}
    </li>
  );
});
