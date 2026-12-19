import { ArrowLeft, BookUp, Check, ChevronDown, Ellipsis, FileText, Grip, Printer, Redo2, Undo2 } from 'lucide-react';
import { canPublish, openPublish } from '@/app/publish/PublishDialog';
import { useMemo, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { AgentStatus } from '@/app/AgentStatus';
import { PrinterChip } from '@/printer';
import { Badge, Button, IconButton, Menu, type MenuEntry } from '@/ui';
import { zoomTo } from '../canvas/view';
import { setMedia } from '../model/commands';
import { useEditor } from '../model/context';
import { action, labelOf, runAction, type ActionEnv } from '../shell/actions';
import { DocName } from '../shell/DocName';
import { describeMedia, MEDIA_CHOICES } from '../shell/media';
import { actionItem } from '../shell/menu';
import { shortcutText } from '../shell/Shortcut';
import s from './desktop.module.css';

const ZOOM_PRESETS = [0.5, 1, 2, 4];

export function TopBar({ env, status }: { env: ActionEnv; status?: ReactNode }) {
  const [, navigate] = useLocation();
  const spec = useEditor((st) => st.doc.media);
  const zoom = useEditor((st) => st.view.zoom);
  const paperOn = useEditor((st) => st.paper);
  const dotsOn = useEditor((st) => st.printDots);
  const canUndo = useEditor((st) => st.canUndo);
  const canRedo = useEditor((st) => st.canRedo);
  // Re-render when the history labels change ("Undo Move").
  useEditor((st) => st.undoLabel);
  useEditor((st) => st.redoLabel);
  const state = env.store.getState();
  const media = useMemo(() => describeMedia(spec), [spec]);
  const pct = Math.round(zoom * 100);

  const mediaItems: MenuEntry[] = [
    { heading: 'Label size' },
    ...MEDIA_CHOICES.map((m) => ({
      label: m.verified ? m.label : `${m.label}, experimental`,
      icon: m.key === media.key ? <Check aria-hidden /> : <span className={s.menuIconSpacer} aria-hidden />,
      onSelect: () => setMedia(env.store, m.key),
    })),
  ];

  const zoomItems: MenuEntry[] = [
    actionItem('zoomIn', env, state),
    actionItem('zoomOut', env, state),
    'separator',
    actionItem('zoomFit', env, state),
    ...ZOOM_PRESETS.map((z) => ({
      label: `${z * 100} %`,
      icon: Math.abs(zoom - z) < 0.01 ? <Check aria-hidden /> : <span className={s.menuIconSpacer} aria-hidden />,
      ...(z === 1 ? { shortcut: shortcutText('1') } : {}),
      onSelect: () => zoomTo(env.store, z),
    })),
  ];

  const undo = action('undo');
  const redo = action('redo');
  const paper = action('paper');
  const dots = action('printDots');

  return (
    <header className={s.topbar}>
      <div className={s.topLeft}>
        <IconButton label="Back to labels" icon={<ArrowLeft />} onClick={() => navigate(routes.home)} />
        <DocName className={s.name} />
        <Menu
          align="start"
          items={mediaItems}
          trigger={
            <Button variant="ghost" size="sm" className={s.media} data-testid="topbar-media" trailingIcon={<ChevronDown />} aria-label={`Label size: ${media.label}`}>
              {media.label}
              {!media.verified && <Badge tone="warning">Experimental</Badge>}
            </Button>
          }
        />
      </div>

      <div className={s.topRight}>
        {status}
        <div className={s.cluster}>
          <IconButton
            label={labelOf(undo, state)}
            shortcut={shortcutText(undo.shortcut?.[0])}
            icon={<Undo2 />}
            disabled={!canUndo}
            onClick={() => runAction(undo, env)}
            data-testid="topbar-undo"
          />
          <IconButton
            label={labelOf(redo, state)}
            shortcut={shortcutText(redo.shortcut?.[0])}
            icon={<Redo2 />}
            disabled={!canRedo}
            onClick={() => runAction(redo, env)}
            data-testid="topbar-redo"
          />
        </div>
        <Menu
          items={zoomItems}
          trigger={
            <Button variant="ghost" size="sm" className={s.zoom} data-testid="topbar-zoom" trailingIcon={<ChevronDown />} aria-label={`Zoom ${pct} %`}>
              {pct} %
            </Button>
          }
        />
        <IconButton
          label={dotsOn ? 'Smooth canvas' : 'Print dots'}
          shortcut={shortcutText(dots.shortcut?.[0])}
          icon={<Grip />}
          pressed={dotsOn || paperOn}
          disabled={paperOn}
          onClick={() => runAction(dots, env)}
          data-testid="topbar-print-dots"
        />
        <IconButton
          label={paperOn ? 'Hide paper preview' : 'Paper preview'}
          shortcut={shortcutText(paper.shortcut?.[0])}
          icon={<FileText />}
          pressed={paperOn}
          onClick={() => runAction(paper, env)}
          data-testid="topbar-paper"
        />
        {canPublish() && (
          <Menu
            items={[{ label: 'Publish to registry…', icon: <BookUp />, onSelect: () => openPublish(env.store.getState().doc) }]}
            trigger={<IconButton label="More" icon={<Ellipsis />} data-testid="topbar-more" />}
          />
        )}
        <span className={s.divider} aria-hidden />
        <AgentStatus />
        <PrinterChip />
        <Button variant="primary" icon={<Printer />} onClick={env.print} data-testid="topbar-print">
          Print
        </Button>
      </div>
    </header>
  );
}
