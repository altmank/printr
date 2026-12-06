import { useEffect, useState } from 'react';
import { Button } from '@/ui';
import { ComponentBrowser } from '../components/ComponentBrowser';
import { COMPONENT_FIXTURES } from '../components/fixtures';
import { IconPicker } from '../icons/IconPicker';
import { ImageImport } from '../image/ImageImport';
import s from './PickersLab.module.css';
import { makePhoto } from './photo';

/**
 * Dev screenshot page, `#/dev/pickers/<scene>`. Each scene opens one picker:
 * `icons`, `icons-current`, `image`, `image-photo` (starts with a generated photo), `image-tall` (50x80 target),
 * `components`, `components-empty`.
 */
const SCENES = ['icons', 'icons-current', 'image', 'image-photo', 'image-tall', 'components', 'components-empty'] as const;
type Scene = (typeof SCENES)[number];

export function PickersLab({ scene }: { scene?: string | undefined }) {
  const current: Scene = SCENES.find((x) => x === scene) ?? 'icons';
  const [open, setOpen] = useState(true);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [last, setLast] = useState('');

  useEffect(() => {
    if (current === 'image-photo' || current === 'image-tall') void makePhoto().then(setPhoto);
  }, [current]);

  const needsPhoto = current === 'image-photo' || current === 'image-tall';
  return (
    <div className={s.page}>
      <nav className={s.nav} aria-label="Scenes" inert={open || undefined}>
        {SCENES.map((x) => (
          <a key={x} href={`#/dev/pickers/${x}`} aria-current={x === current ? 'page' : undefined} className={s.link}>
            {x}
          </a>
        ))}
      </nav>
      <div inert={open || undefined}>
        <Button variant="primary" onClick={() => setOpen(true)}>
          Open {current}
        </Button>
        {last && <p className={s.result}>Picked: {last}</p>}
      </div>

      {(current === 'icons' || current === 'icons-current') && (
        <IconPicker
          open={open}
          onOpenChange={setOpen}
          onPick={setLast}
          {...(current === 'icons-current' ? { current: 'lucide:flame' } : {})}
        />
      )}
      {current.startsWith('image') && (!needsPhoto || photo) && (
        <ImageImport
          key={current}
          open={open}
          onOpenChange={setOpen}
          onDone={(r) => setLast(`${r.naturalWidth}×${r.naturalHeight}, ${r.patch.dither}`)}
          {...(current === 'image-tall' ? { target: { widthDots: 384, heightDots: 640 } } : {})}
          {...(needsPhoto && photo ? { initialFile: photo } : {})}
        />
      )}
      {current.startsWith('components') && (
        <ComponentBrowser
          open={open}
          onOpenChange={setOpen}
          onPick={setLast}
          source={current === 'components' ? COMPONENT_FIXTURES : new Map()}
        />
      )}
    </div>
  );
}
