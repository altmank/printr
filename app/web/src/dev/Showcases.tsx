import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import s from './Gallery.module.css';

/**
 * "Label design" part of the design-system sheet (#/ui). Each stream owns a showcase in its own folder
 * (`src/<stream>/dev/Showcase.tsx`, exporting `Showcase`) and renders cards with `<ShowcaseCard>`. Order below.
 */
const ORDER = ['editor', 'library', 'pickers'];
const modules = import.meta.glob<{ Showcase: ComponentType }>('../*/dev/Showcase.tsx');

const entries = Object.entries(modules)
  .map(([path, load]) => ({ stream: path.split('/')[1] ?? path, C: lazy(async () => ({ default: (await load()).Showcase })) }))
  .sort((a, b) => (ORDER.indexOf(a.stream) + 99) % 99 - ((ORDER.indexOf(b.stream) + 99) % 99));

export function Showcases() {
  if (entries.length === 0) return <p className={s.pending}>Label design showcases are on their way.</p>;
  return (
    <>
      {entries.map(({ stream, C }) => (
        <Boundary key={stream} stream={stream}>
          <Suspense fallback={<div className={s.pending}>Loading {stream}…</div>}>
            <C />
          </Suspense>
        </Boundary>
      ))}
    </>
  );
}

/** One stream's broken showcase (work in progress) must not take down the sheet. */
class Boundary extends Component<{ stream: string; children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <p className={s.pending}>
        {this.props.stream} showcase is being rebuilt ({this.state.error.slice(0, 120)})
      </p>
    );
  }
}
