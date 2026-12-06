import { useMemo } from 'react';
import { Badge, Segmented, Switch } from '@/ui';
import { setMedia } from '../model/commands';
import { useEditor } from '../model/context';
import type { ActionEnv } from '../shell/actions';
import { describeMedia, MEDIA_CHOICES } from '../shell/media';
import s from './phone.module.css';

/** Label-level settings on the phone (desktop has them in the top bar): size, print dots and paper preview. */
export function MoreSection({ env }: { env: ActionEnv }) {
  const spec = useEditor((st) => st.doc.media);
  const media = useMemo(() => describeMedia(spec), [spec]);
  const paper = useEditor((st) => st.paper);
  const dots = useEditor((st) => st.printDots);
  return (
    <div className={s.more}>
      <div className={s.moreStack}>
        <span className={s.moreLabel}>
          Label size
          {!media.verified && <Badge tone="warning">Experimental</Badge>}
        </span>
        <Segmented
          aria-label="Label size"
          full
          value={media.key ?? ''}
          options={MEDIA_CHOICES.map((m) => ({ value: m.key, label: m.label }))}
          onChange={(k) => setMedia(env.store, k)}
        />
      </div>
      <div className={s.moreRow}>
        <span className={s.moreLabel}>Print dots</span>
        <Switch checked={dots || paper} disabled={paper} onChange={(on: boolean) => env.store.setUi({ printDots: on })} aria-label="Print dots" data-testid="more-print-dots" />
      </div>
      <div className={s.moreRow}>
        <span className={s.moreLabel}>Paper preview</span>
        <Switch checked={paper} onChange={(on: boolean) => env.store.setUi({ paper: on })} aria-label="Paper preview" />
      </div>
    </div>
  );
}
