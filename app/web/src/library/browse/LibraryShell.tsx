import { History, House, LayoutGrid, Plus, Settings, Shapes, SquarePen, Tag } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { useLabels } from '@/library/store';
import { AgentStatus } from '@/app/AgentStatus';
import { PrinterChip } from '@/printer';
import { Button, cx, useIsPhone } from '@/ui';
import { setHomeView, useHomeView, type HomeSection } from './homeView';
import s from './LibraryShell.module.css';
import { useLibraryView } from './useLibrarySearch';

export type ShellPlace = HomeSection | 'new' | 'history';

export interface LibraryShellProps {
  /** Highlighted place in the sidebar / bottom nav. */
  place: ShellPlace;
  /** Desktop top bar content (left of the printer chip). */
  topbar?: ReactNode;
  children: ReactNode;
}

/** Library chrome: desktop sidebar + top bar (printer chip), phone bottom nav. Screens render their own content. */
export function LibraryShell({ place, topbar, children }: LibraryShellProps) {
  const phone = useIsPhone();
  const [location, navigate] = useLocation();
  const { category } = useHomeView();
  const myCount = useLabels().length;
  const { catalog, categoryCounts } = useLibraryView();

  const go = (section: HomeSection, cat?: string) => {
    setHomeView({ section, category: cat, query: '' });
    if (location !== routes.home) navigate(routes.home);
  };

  if (phone) {
    const tab = (key: ShellPlace | 'settings', label: string, icon: ReactNode, onClick: () => void) => (
      <button type="button" className={cx(s.tab, place === key && s.tabOn)} aria-current={place === key ? 'page' : undefined} onClick={onClick}>
        {icon}
        <span>{label}</span>
      </button>
    );
    return (
      <div className={s.phone}>
        <div className={s.phoneScroll}>{children}</div>
        <nav className={s.bottomNav} aria-label="Main">
          {tab('library', 'Home', <House />, () => go('library'))}
          {tab('templates', 'Templates', <Shapes />, () => go('templates'))}
          {tab('new', 'New', <Plus />, () => navigate(routes.newLabel))}
          {tab('history', 'History', <History />, () => navigate(routes.history))}
          {tab('settings', 'Settings', <Settings />, () => navigate(routes.settings))}
        </nav>
      </div>
    );
  }

  const item = (on: boolean, label: string, icon: ReactNode, onClick: () => void, count?: number) => (
    <button key={label} type="button" className={cx(s.navItem, on && s.navOn)} aria-current={on ? 'page' : undefined} onClick={onClick}>
      {icon}
      <span className={s.navLabel}>{label}</span>
      {count !== undefined && count > 0 && <span className={s.navCount}>{count}</span>}
    </button>
  );

  return (
    <div className={s.shell}>
      <aside className={s.sidebar}>
        <div className={s.brand}>
          <img className={s.brandMark} src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={22} height={22} />
          <span className={s.brandName}>PrintR</span>
        </div>
        <Button variant="primary" block icon={<SquarePen />} className={s.newBtn} aria-current={place === 'new' ? 'page' : undefined} onClick={() => navigate(routes.newLabel)}>
          New label
        </Button>
        <nav className={s.nav} aria-label="Library">
          {item(place === 'library', 'Library', <LayoutGrid />, () => go('library'))}
          {item(place === 'mine', 'My labels', <Tag />, () => go('mine'), myCount)}
          {item(place === 'templates' && !category, 'Templates', <Shapes />, () => go('templates'), catalog.templates.length)}
          {item(place === 'history', 'History', <History />, () => navigate(routes.history))}
        </nav>
        {catalog.categories.length > 0 && (
          <nav className={s.nav} aria-label="Categories">
            <div className={s.navHead}>Categories</div>
            {catalog.categories.map((c) =>
              item(
                place === 'templates' && category === c.id,
                c.name,
                <span className={s.catDot} aria-hidden />,
                () => go('templates', c.id),
                categoryCounts.get(c.id),
              ),
            )}
          </nav>
        )}
        <div className={s.spacer} />
        <nav className={s.nav} aria-label="App">
          {item(false, 'Settings', <Settings />, () => navigate(routes.settings))}
        </nav>
      </aside>
      <div className={s.main}>
        <header className={s.topbar}>
          <div className={s.topbarContent}>{topbar}</div>
          <AgentStatus />
          <PrinterChip />
        </header>
        <div className={s.scroll}>{children}</div>
      </div>
    </div>
  );
}
