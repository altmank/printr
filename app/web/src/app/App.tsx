import { AlertTriangle } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Route, Router, Switch } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { DevLab } from '@/app/DevLab';
import { getPlatform } from '@/platform';
import { Button, EmptyState, setBackRegistrar, Toaster, TooltipProvider, useTheme } from '@/ui';

// Screens load lazily: smaller first paint, and one stream's broken module can't blank the other screens.
const HomeScreen = lazy(() => import('@/library').then((m) => ({ default: m.HomeScreen })));
const NewLabelScreen = lazy(() => import('@/library').then((m) => ({ default: m.NewLabelScreen })));
const QuickPrintScreen = lazy(() => import('@/library').then((m) => ({ default: m.QuickPrintScreen })));
const HistoryScreen = lazy(() => import('@/library').then((m) => ({ default: m.HistoryScreen })));
const ReprintScreen = lazy(() => import('@/library').then((m) => ({ default: m.ReprintScreen })));
const PrintSheetHost = lazy(() => import('@/library').then((m) => ({ default: m.PrintSheetHost })));
const DesignerScreen = lazy(() => import('@/editor').then((m) => ({ default: m.DesignerScreen })));
const SettingsScreen = lazy(() => import('@/settings/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));
const AgentLinkMount = lazy(() => import('@/app/AgentLinkMount').then((m) => ({ default: m.AgentLinkMount })));
const PublishHost = lazy(() => import('@/app/publish/PublishDialog').then((m) => ({ default: m.PublishHost })));
// Android back closes open sheets and editors before it leaves a screen (ui/useBackHandler).
setBackRegistrar((handler) => getPlatform().app.onBack(handler));

const Gallery = lazy(() => import('@/dev/Gallery').then((m) => ({ default: m.Gallery })));

/** App root: providers + routes (see ./routes.ts). Hash routing works in the PWA and Capacitor's WebView alike. */
export function App() {
  // Template registry: cached library at once, quiet background sync (docs/registry.md). Lazy so core's sync
  // code stays out of the first paint.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    void import('@/app/registry/engine').then((m) => {
      if (live) stop = m.initRegistry();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  const { pref, theme, setPref } = useTheme();
  return (
    <TooltipProvider>
      <Router hook={useHashLocation}>
        <ScreenBoundary>
          <Suspense fallback={null}>
            <Switch>
              <Route path="/">
                <HomeScreen />
              </Route>
              <Route path="/new">
                <NewLabelScreen />
              </Route>
              <Route path="/print/:id">{(p) => <QuickPrintScreen id={decodeURIComponent(p.id)} />}</Route>
              <Route path="/history">
                <HistoryScreen />
              </Route>
              <Route path="/history/:id">{(p) => <ReprintScreen id={decodeURIComponent(p.id)} />}</Route>
              <Route path="/edit/:id">{(p) => <DesignerScreen docId={decodeURIComponent(p.id)} />}</Route>
              <Route path="/settings">
                <SettingsScreen />
              </Route>
              <Route path="/dev/:stream/:scene?">
                {(p) => (
                  <div className="dev-scroll">
                    <DevLab stream={p.stream} scene={p.scene} />
                  </div>
                )}
              </Route>
              <Route path="/ui">
                <div className="dev-scroll">
                  <Gallery themePref={pref} setThemePref={setPref} />
                </div>
              </Route>
            </Switch>
          </Suspense>
        </ScreenBoundary>
        {/* One-tap prints (presets, History) confirm here; inside the Router for "Edit first". */}
        <Suspense fallback={null}>
          <PrintSheetHost />
        </Suspense>
      </Router>
      {/* Agent link is desktop-only (orch 56d6300); it stays idle until the user turns it on in Settings. */}
      {getPlatform().kind !== 'android' && (
        <Suspense fallback={null}>
          <AgentLinkMount />
        </Suspense>
      )}
      {/* Publish to library: desktop app only (it has the gh-backed publisher). */}
      {getPlatform().publisher && (
        <Suspense fallback={null}>
          <PublishHost />
        </Suspense>
      )}
      <Toaster theme={theme} />
    </TooltipProvider>
  );
}

/** Catches a screen that fails to load or render, so the user can go home instead of seeing a blank page. */
class ScreenBoundary extends Component<{ children: ReactNode }, { error: Error | null; at: string }> {
  override state = { error: null as Error | null, at: location.hash };
  static getDerivedStateFromError(error: Error) {
    return { error, at: location.hash };
  }
  override componentDidMount() {
    addEventListener('hashchange', this.reset);
  }
  override componentWillUnmount() {
    removeEventListener('hashchange', this.reset);
  }
  reset = () => {
    if (this.state.error && location.hash !== this.state.at) this.setState({ error: null, at: location.hash });
  };
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <EmptyState
        icon={<AlertTriangle />}
        title="This screen didn’t load"
        action={<Button onClick={() => (location.hash = '#/')}>Go to labels</Button>}
      >
        {this.state.error.message}
      </EmptyState>
    );
  }
}
