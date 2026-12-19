import type { FieldValues, Template } from '@p1l/core';
import { Copy, MoreHorizontal, PencilLine, Printer, Star } from 'lucide-react';
import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { labelDims, TemplateThumb } from '@/render';
import { Button, ContextMenu, cx, IconButton, Menu, Sheet, useIsPhone, type MenuEntry } from '@/ui';
import s from './TemplateCard.module.css';
import { useLongPress } from './useLongPress';

export interface TemplateCardProps {
  id: string;
  template: Template;
  /** Quiet line under the name: size, category, "Printed 2 h ago". */
  meta?: ReactNode;
  /** Small tag on the paper's corner, e.g. "Experimental". */
  badge?: ReactNode;
  favorite?: boolean;
  /** Shows the star toggle (desktop) and a Favorite item in the menus. */
  onToggleFavorite?: () => void;
  onPrint: () => void;
  onEdit: () => void;
  /** Without it, Duplicate is hidden (preset tiles). */
  onDuplicate?: (() => void) | undefined;
  /** Edit action label (default "Edit"; preset tiles: "Edit first"). */
  editLabel?: string;
  /** Values to draw the thumbnail with (preset tiles). */
  values?: FieldValues | undefined;
  /** Name shown under the card (default the template's). */
  name?: string;
  /** Extra menu entries after Favorite (Export, Delete for saved labels). */
  menu?: MenuEntry[];
}

/**
 * A library card: the label on paper as the hero, its name and a quiet meta line.
 * Click/Enter = print (opens quick print). Desktop: hover or focus reveals Print, Edit, Duplicate and ⋯; right-click
 * opens the same menu. Phone: tap prints, long-press (500 ms) opens the actions in a sheet.
 */
export function TemplateCard({
  id, template, meta, badge, favorite, onToggleFavorite, onPrint, onEdit, onDuplicate, menu = [], editLabel = 'Edit', values, name = template.name,
}: TemplateCardProps) {
  const phone = useIsPhone();
  const [sheet, setSheet] = useState(false);
  const longPress = useLongPress(() => setSheet(true));
  const dims = labelDims(template.media);

  const favoriteEntry: MenuEntry[] = onToggleFavorite
    ? [{ label: favorite ? 'Remove from favorites' : 'Add to favorites', icon: <Star />, onSelect: onToggleFavorite }]
    : [];
  const extra: MenuEntry[] = [...favoriteEntry, ...(favoriteEntry.length && menu.length ? (['separator'] as const) : []), ...menu];
  const all: MenuEntry[] = [
    { label: 'Print…', icon: <Printer />, shortcut: '↵', onSelect: onPrint },
    { label: editLabel, icon: <PencilLine />, onSelect: onEdit },
    ...(onDuplicate ? [{ label: 'Duplicate', icon: <Copy />, onSelect: onDuplicate }] : []),
    ...(extra.length ? (['separator'] as const) : []),
    ...extra,
  ];

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return; // keys inside the action buttons and menus are theirs
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPrint();
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      setSheet(true);
    }
  };

  const card = (
    <article
      className={s.card}
      tabIndex={0}
      aria-label={`${name}${favorite ? ', favorite' : ''}. Enter to print.`}
      data-id={id}
      onClick={onPrint}
      onKeyDown={onKeyDown}
      {...(phone ? longPress : {})}
    >
      <div className={s.stage}>
        <div className={s.fit}>
          <div className={s.paper} style={{ '--ar': dims.width / dims.height } as CSSProperties}>
            <TemplateThumb template={template} values={values} />
          </div>
        </div>
        {badge && <span className={s.badge}>{badge}</span>}
        {favorite && phone && <Star className={s.starMark} aria-hidden />}
        {!phone && (
          // Clicks and keys in here (and in the menu portal, which React bubbles through) must not reach the card.
          <div className={s.actions} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            {onToggleFavorite && (
              <IconButton
                className={cx(s.star, favorite && s.starOn)}
                size="sm"
                label={favorite ? 'Remove from favorites' : 'Add to favorites'}
                icon={<Star />}
                pressed={!!favorite}
                onClick={onToggleFavorite}
              />
            )}
            <div className={s.toolbar}>
              <Button variant="primary" size="sm" icon={<Printer />} onClick={onPrint}>
                Print
              </Button>
              <IconButton size="sm" label={editLabel} icon={<PencilLine />} onClick={onEdit} />
              {onDuplicate && <IconButton size="sm" label="Duplicate" icon={<Copy />} onClick={onDuplicate} />}
              {extra.length > 0 && <Menu trigger={<IconButton size="sm" label="More" icon={<MoreHorizontal />} />} items={extra} />}
            </div>
          </div>
        )}
      </div>
      <div className={s.info}>
        <span className={s.name}>{name}</span>
        {meta && <span className={s.meta}>{meta}</span>}
      </div>
    </article>
  );

  return (
    <>
      {phone ? card : <ContextMenu items={all}>{card}</ContextMenu>}
      <Sheet open={sheet} onOpenChange={setSheet} title={name} description={meta}>
        <ActionList entries={all} onDone={() => setSheet(false)} />
      </Sheet>
    </>
  );
}

/** Menu entries as big touch rows (the phone long-press sheet). */
function ActionList({ entries, onDone }: { entries: MenuEntry[]; onDone: () => void }) {
  return (
    <div className={s.sheetList} role="menu">
      {entries.map((it, i) => {
        if (it === 'separator') return <hr key={i} className={s.sheetSep} />;
        if ('heading' in it)
          return (
            <div key={i} className={s.sheetHeading} role="presentation">
              {it.heading}
            </div>
          );
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={cx(s.sheetItem, it.danger && s.sheetDanger)}
            disabled={it.disabled}
            onClick={() => {
              onDone();
              it.onSelect();
            }}
          >
            {it.icon}
            {it.label}
          </button>
        );
      })}
    </div>
  );
}
