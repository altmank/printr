import { ArrowRight, Shapes, SquarePen } from 'lucide-react';
import type { ReactNode } from 'react';
import s from './StartPair.module.css';

interface StartPairProps {
  templateCount: number;
  onNew: () => void;
  onBrowse: () => void;
}

/** First run: the two ways in, side by side. Replaces empty Recent/Favorites sections until there is history. */
export function StartPair({ templateCount, onNew, onBrowse }: StartPairProps) {
  return (
    <nav className={s.pair} aria-label="Get started">
      <Tile icon={<SquarePen />} title="New label" onClick={onNew} primary>
        Start blank at your label size, or from a template.
      </Tile>
      <Tile icon={<Shapes />} title="Browse templates" onClick={onBrowse}>
        {templateCount} ready to print. Labels you print show up here for one-tap reprints.
      </Tile>
    </nav>
  );
}

function Tile({ icon, title, children, onClick, primary }: { icon: ReactNode; title: string; children: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button type="button" className={s.tile} data-primary={primary || undefined} onClick={onClick}>
      <span className={s.icon} aria-hidden>
        {icon}
      </span>
      <span className={s.text}>
        <span className={s.title}>{title}</span>
        <span className={s.line}>{children}</span>
      </span>
      <ArrowRight className={s.arrow} aria-hidden />
    </button>
  );
}
