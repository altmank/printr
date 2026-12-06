import { Ruler, SearchX } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { useSettings, type CustomRoll } from '@/app/settings';
import { blankTemplate, createBlank, duplicateTemplate } from '@/library/store';
import { labelDims } from '@/render';
import { Button, EmptyState, Segmented, toast, useIsPhone } from '@/ui';
import { CardCell, CardGrid } from './CardGrid';
import { CategoryChips } from './CategoryChips';
import { ChoiceCard } from './ChoiceCard';
import { createCustomBlank } from './createCustomBlank';
import { CustomSizeSheet, type CustomSize } from './CustomSizeSheet';
import { LibraryShell } from './LibraryShell';
import { compactSize } from './meta';
import { SearchField, useSearchHotkeys } from './SearchField';
import { Section } from './Section';
import { useLibrarySearch, useLibraryView } from './useLibrarySearch';
import s from './NewLabelScreen.module.css';

/** Built-in stock sizes offered as blank labels, in this order. */
const BLANK_SIZES = ['30x50', '50x80'] as const;
type SizeFilter = 'all' | (typeof BLANK_SIZES)[number];

/** A preset as the user measures it on the roll, width × length ("30x50" stock → "50 × 30"), without the unit. */
const keyName = (key: string) => labelDims(key).label.replace(/\s*mm$/, '');

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const blankPreview = (key: string) => blankTemplate(`preview/blank-${key}`, key, `Blank ${keyName(key)}`);
const rollPreview = (r: CustomRoll) =>
  blankTemplate(`preview/roll-${r.id}`, { widthMm: r.widthMm, lengthMm: r.lengthMm, gapMm: r.gapMm, orientation: r.orientation }, r.name);

/**
 * New label: start blank (stock sizes, My rolls, or a custom size) or from a template.
 * Choosing creates the label in My labels and opens it in the editor.
 */
export function NewLabelScreen() {
  const phone = useIsPhone();
  const [, navigate] = useLocation();
  const { rolls } = useSettings();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | undefined>();
  const [size, setSize] = useState<SizeFilter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchHotkeys(searchRef);

  const { templates } = useLibrarySearch(query, category, size === 'all' ? undefined : size);
  const blanks = useMemo(() => BLANK_SIZES.map((k) => ({ key: k, template: blankPreview(k), dims: labelDims(k) })), []);
  const rollCards = useMemo(() => rolls.map((r) => ({ roll: r, template: rollPreview(r) })), [rolls]);
  const { catalog, categoryNames, categoryCounts: counts } = useLibraryView();

  /** Runs one create action at a time, then opens the new label in the editor. */
  const start = async (key: string, create: () => Promise<string>, what: string) => {
    if (busy) return;
    setBusy(key);
    try {
      navigate(routes.edit(await create()));
    } catch (e) {
      toast.error(`Couldn’t create ${what}`, { description: errorText(e) });
      setBusy(null);
    }
  };
  const createCustom = async (z: CustomSize) => {
    await start('custom', () => createCustomBlank(z.widthMm, z.lengthMm, { gapMm: z.gapMm, orientation: z.orientation }), 'the label');
  };

  const sizeOptions = [
    { value: 'all' as const, label: 'All' },
    ...BLANK_SIZES.map((k) => ({ value: k, label: keyName(k) })),
  ];
  const search = (
    <SearchField
      ref={searchRef}
      value={query}
      onChange={setQuery}
      placeholder="Search templates"
      hint={!phone}
      size={phone ? 'lg' : 'md'}
      className={s.search}
    />
  );

  return (
    <LibraryShell place="new" topbar={!phone && search}>
      <div className={s.page}>
        <header className={s.hero}>
          <h1 className={s.title}>New label</h1>
          {!phone && <p className={s.subtitle}>Start blank or from a template. Everything stays editable.</p>}
        </header>

        <Section title="Start blank">
          <CardGrid aria-label="Blank labels" className={s.blanks}>
            {blanks.map(({ key, template, dims }) => (
              <CardCell key={key}>
                <ChoiceCard
                  template={template}
                  title={`Blank ${keyName(key)}`}
                  meta={dims.label}
                  badge={dims.experimental ? 'Experimental' : undefined}
                  busy={busy === key}
                  disabled={!!busy}
                  onChoose={() => void start(key, () => createBlank(key), 'a blank label')}
                />
              </CardCell>
            ))}
            {rollCards.map(({ roll, template }) => (
              <CardCell key={roll.id}>
                <ChoiceCard
                  template={template}
                  title={roll.name}
                  meta={`My roll${roll.orientation === 'landscape' ? ' · turned' : ''}`}
                  busy={busy === roll.id}
                  disabled={!!busy}
                  onChoose={() =>
                    void start(roll.id, () => createCustomBlank(roll.widthMm, roll.lengthMm, { gapMm: roll.gapMm, orientation: roll.orientation }), 'the label')
                  }
                />
              </CardCell>
            ))}
            <CardCell>
              <ChoiceCard
                icon={<Ruler />}
                title="Custom…"
                meta="Any size, in mm"
                busy={busy === 'custom'}
                disabled={!!busy}
                onChoose={() => setCustomOpen(true)}
              />
            </CardCell>
          </CardGrid>
        </Section>

        <Section title="From a template" count={templates.length}>
          <div className={s.filters}>
            {phone && search}
            <div className={s.filterRow}>
              {catalog.categories.length > 0 && (
                <CategoryChips
                  categories={catalog.categories}
                  value={category}
                  onChange={setCategory}
                  counts={counts}
                  scroll={phone}
                  className={s.chips}
                />
              )}
              <Segmented aria-label="Label size" value={size} options={sizeOptions} onChange={setSize} className={s.size} />
            </div>
          </div>
          {templates.length === 0 ? (
            <EmptyState
              icon={<SearchX />}
              title={query.trim() ? `No templates match “${query.trim()}”` : 'No templates in this selection'}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery('');
                    setCategory(undefined);
                    setSize('all');
                  }}
                >
                  Show all templates
                </Button>
              }
            >
              Or start blank above and design it yourself.
            </EmptyState>
          ) : (
            <CardGrid aria-label="Templates">
              {templates.map((t) => {
                const dims = labelDims(t.template.media);
                const cat = t.category ? categoryNames.get(t.category) : undefined;
                return (
                  <CardCell key={t.id}>
                    <ChoiceCard
                      template={t.template}
                      title={t.name}
                      meta={[compactSize(dims.label), cat].filter(Boolean).join(' · ')}
                      badge={dims.experimental ? 'Experimental' : undefined}
                      busy={busy === t.id}
                      disabled={!!busy}
                      onChoose={() => void start(t.id, () => duplicateTemplate(t.id), `a copy of “${t.name}”`)}
                    />
                  </CardCell>
                );
              })}
            </CardGrid>
          )}
        </Section>
      </div>
      <CustomSizeSheet open={customOpen} onOpenChange={setCustomOpen} onCreate={createCustom} />
    </LibraryShell>
  );
}
