import {
  Component,
  type ComponentType,
  type ErrorInfo,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Footer } from './components/layout/Footer';
import { PageSkeleton, TopProgressBar } from './components/layout/MotionPrimitives';
import { Navbar } from './components/layout/Navbar';
import { WormholePanelGlass } from './components/layout/WormholePanelGlass';
import { api, type BootstrapPayload, readSWRCache, subscribeBootstrap } from './lib/api';
import { etfApi } from './lib/etfApi';
import { intelApi } from './lib/intelApi';
import { PresenceProvider } from './lib/presence';
import {
  loadChangelogPage,
  loadEtfPage,
  loadFundsPage,
  loadHomePage,
  loadIntelPage,
  loadLabPage,
  loadMarkdownRenderer,
  loadNoteDetailPage,
  loadNotesPage,
  loadProjectDetailPage,
  loadProjectsPage,
  loadRadarPage,
  loadStocksPage,
  prefetchLabTab,
  prefetchStocksTab,
} from './lib/routePrefetch';
import { isWormholeTheme, ThemeProvider, useTheme } from './lib/theme';

const CHUNK_RELOAD_KEY = 'yellven_chunk_reload_ts';

// Let Vite reject the import. Only lazyWithRetry should reload for a failed
// navigation, while a speculative import can catch the same error silently.
const preloadErrors = new WeakSet<Error>();
window.addEventListener('vite:preloadError', (event) => {
  preloadErrors.add(event.payload);
});

function isChunkLoadError(err: unknown): boolean {
  if (err instanceof Error && preloadErrors.has(err)) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('error loading dynamically imported module')
  );
}

function triggerSafeReloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (Date.now() - last > 15_000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch {
    window.location.reload();
    return true;
  }
  return false;
}

function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(() =>
    factory().catch((err) => {
      if (isChunkLoadError(err) && triggerSafeReloadOnce()) {
        // Keep suspense pending while the browser reloads fresh index.html.
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    })
  );
}

class RouteErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || '页面渲染异常' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error)) {
      triggerSafeReloadOnce();
      return;
    }
    console.error('RouteErrorBoundary caught:', error, info);
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-[60vh] max-w-[1280px] items-center justify-center border-x border-line-subtle px-6 py-16">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface p-8 text-center">
            <div className="font-mono text-xs uppercase tracking-[0.2em] text-ink-dim">
              页面资源已更新
            </div>
            <h2 className="mt-2 text-lg font-semibold text-ink">站点资源刚刚更新或加载中断</h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              点击下方按钮重新加载最新页面资源即可恢复正常。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center justify-center rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
            >
              重新加载页面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const HomePage = lazyWithRetry(loadHomePage);
if (typeof window !== 'undefined' && window.location.pathname === '/') {
  void loadHomePage();
}

const LabPage = lazyWithRetry(() => {
  const tab =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
  prefetchLabTab(tab);
  return loadLabPage();
});
const GeekTerminal = lazyWithRetry(() => import('./components/terminal/GeekTerminal'));
const SitePet = lazyWithRetry(() => import('./components/pet/SitePet'));
const loadWormholeBackdrop = () => import('./components/three/WormholeBackdrop');
const WormholeBackdrop = lazyWithRetry(loadWormholeBackdrop);
const loadWormholeLiquidGlassFilters = () =>
  import('./components/layout/WormholeLiquidGlassFilters').then((m) => ({
    default: m.WormholeLiquidGlassFilters,
  }));
const WormholeLiquidGlassFilters = lazyWithRetry(loadWormholeLiquidGlassFilters);
if (typeof document !== 'undefined' && isWormholeTheme(document.documentElement.dataset.theme)) {
  void loadWormholeBackdrop();
}
const FundsPage = lazyWithRetry(() => {
  void api.prefetchFunds();
  return loadFundsPage();
});
const StocksPage = lazyWithRetry(() => {
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  prefetchStocksTab(params.get('tab'), {
    symbol: params.get('symbol'),
    peers: params.get('peers'),
  });
  return loadStocksPage();
});
const RadarPage = lazyWithRetry(() => {
  void api.prefetchRadar();
  return loadRadarPage();
});
const EtfPage = lazyWithRetry(() => {
  etfApi.prefetch();
  return loadEtfPage();
});
const IntelPage = lazyWithRetry(() => {
  void intelApi.prefetch();
  return loadIntelPage();
});
const NotesPage = lazyWithRetry(() => {
  void api.prefetchNotes();
  return loadNotesPage();
});
const NoteDetailPage = lazyWithRetry(() => {
  void loadMarkdownRenderer();
  const match =
    typeof window !== 'undefined' ? window.location.pathname.match(/^\/notes\/([^/?#]+)/) : null;
  if (match?.[1]) {
    try {
      void api.prefetchNote(decodeURIComponent(match[1]));
    } catch {
      /* ignore malformed URI */
    }
  }
  return loadNoteDetailPage();
});
const ProjectsPage = lazyWithRetry(() => {
  void api.prefetchProjects();
  return loadProjectsPage();
});
const ProjectDetailPage = lazyWithRetry(() => {
  void loadMarkdownRenderer();
  const match =
    typeof window !== 'undefined' ? window.location.pathname.match(/^\/projects\/([^/?#]+)/) : null;
  if (match?.[1]) {
    try {
      void api.prefetchProject(decodeURIComponent(match[1]));
    } catch {
      /* ignore malformed URI */
    }
  }
  return loadProjectDetailPage();
});
const ChangelogPage = lazyWithRetry(() => {
  void api.prefetchChangelog();
  return loadChangelogPage();
});
const AdminPage = lazyWithRetry(() => {
  void api.prefetchAuthMe();
  return import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }));
});

function resolveDocumentTitle(pathname: string, brand: string, brandSub: string): string {
  if (pathname.startsWith('/lab')) return `实验室 · ${brand}`;
  if (pathname.startsWith('/funds')) return `QDII 限购监控 · ${brand}`;
  if (pathname.startsWith('/stocks')) return `个股研报 · ${brand}`;
  if (pathname.startsWith('/radar')) return `市场雷达 · ${brand}`;
  if (pathname.startsWith('/etf')) return `汪汪队 ETF 跟踪器 · ${brand}`;
  if (pathname.startsWith('/intel')) return `每日情报 · ${brand}`;
  if (pathname.startsWith('/notes')) return `笔记 · ${brand}`;
  if (pathname.startsWith('/projects')) return `项目 · ${brand}`;
  if (pathname.startsWith('/changelog')) return `改动日志 · ${brand}`;
  if (pathname.startsWith('/admin')) return `管理后台 · ${brand}`;
  return brandSub ? `${brand} — ${brandSub}` : brand;
}

function AnimatedRoutes({
  bootstrap,
  showPanelGlass,
}: {
  bootstrap: BootstrapPayload | null;
  showPanelGlass: boolean;
}) {
  const { pathname } = useLocation();
  const previousPathname = useRef(pathname);
  const initialReferrerSent = useRef(false);
  const brand = bootstrap?.site?.brand?.trim() || '靠谱档案';
  const brandSub = bootstrap?.site?.brandSub?.trim() || '';

  useEffect(() => {
    if (pathname === '/' && previousPathname.current !== '/') {
      void api.revalidateBootstrap();
    }
    previousPathname.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (pathname.startsWith('/admin')) return;
    const ref = !initialReferrerSent.current ? document.referrer || '' : '';
    initialReferrerSent.current = true;
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(() => api.recordVisit(pathname, ref), {
        timeout: 900,
      });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(() => api.recordVisit(pathname, ref), 500);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    document.title = resolveDocumentTitle(pathname, brand, brandSub);
  }, [pathname, brand, brandSub]);

  return (
    <RouteErrorBoundary resetKey={pathname}>
      <div key={pathname} className="animate-page-enter">
        {showPanelGlass && <WormholePanelGlass />}
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/" element={<HomePage bootstrap={bootstrap} />} />
            <Route path="/lab" element={<LabPage />} />
            <Route path="/funds" element={<FundsPage />} />
            <Route path="/radar" element={<RadarPage />} />
            <Route path="/etf" element={<EtfPage />} />
            <Route path="/stocks" element={<StocksPage />} />
            <Route path="/intel" element={<IntelPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/notes/:slug" element={<NoteDetailPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:slug" element={<ProjectDetailPage />} />
            <Route path="/changelog" element={<ChangelogPage />} />
            <Route path="/admin" element={<AdminPage site={bootstrap?.site ?? null} />} />
          </Routes>
        </Suspense>
      </div>
    </RouteErrorBoundary>
  );
}

function TerminalLauncher() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const toggle = () => setOpen((value) => !value);
    function keyboard(e: KeyboardEvent) {
      if (
        e.key !== '`' ||
        e.repeat ||
        e.isComposing ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.defaultPrevented
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.closest('input, textarea, select'))
      )
        return;
      e.preventDefault();
      toggle();
    }
    window.addEventListener('keydown', keyboard);
    window.addEventListener('observatory:toggle-terminal', toggle);
    return () => {
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('observatory:toggle-terminal', toggle);
    };
  }, []);
  return open ? (
    <Suspense fallback={null}>
      <GeekTerminal onClose={() => setOpen(false)} />
    </Suspense>
  ) : null;
}

function AppShell({ bootstrap }: { bootstrap: BootstrapPayload | null }) {
  const { pathname } = useLocation();
  const { themeId } = useTheme();
  const isAdminRoute = pathname.startsWith('/admin');
  const showWormhole = isWormholeTheme(themeId);
  const showNebula = themeId === 'wormhole';
  const site = bootstrap?.site ?? null;

  useEffect(() => {
    if (!isAdminRoute) {
      void api.getBootstrap({ silent: Boolean(bootstrap) }).catch(() => {});
    }
  }, [isAdminRoute]);

  return (
    <div
      className={`flex min-h-screen flex-col text-ink ${showWormhole ? 'isolate bg-transparent' : 'bg-bg'}`}
    >
      {showWormhole && (
        <>
          <Suspense fallback={null}>
            <WormholeBackdrop showNebula={showNebula} />
          </Suspense>
          <Suspense fallback={null}>
            <WormholeLiquidGlassFilters />
          </Suspense>
          <div
            className={
              isAdminRoute ? 'wormhole-top-scrim wormhole-top-scrim--admin' : 'wormhole-top-scrim'
            }
            aria-hidden="true"
          />
        </>
      )}
      {!isAdminRoute && <Navbar site={site} />}
      {isAdminRoute && <TopProgressBar variant="fixed" />}
      {!isAdminRoute && <TerminalLauncher />}
      <main
        className={
          showWormhole
            ? !isAdminRoute && pathname !== '/'
              ? 'wormhole-content relative z-[1] flex-1'
              : 'relative z-[1] flex-1'
            : 'flex-1'
        }
      >
        <AnimatedRoutes
          bootstrap={bootstrap}
          showPanelGlass={showWormhole && !isAdminRoute && pathname !== '/'}
        />
      </main>
      {!isAdminRoute && <Footer site={site} />}
      <Suspense fallback={null}>
        <SitePet />
      </Suspense>
    </div>
  );
}

export default function App() {
  // Hydrate immediately from localStorage SWR snapshot (0ms paint on revisit), then refresh live
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(() =>
    readSWRCache<BootstrapPayload>('bootstrap')
  );

  useEffect(() => {
    const unsubscribe = subscribeBootstrap(setBootstrap);
    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        !window.location.pathname.startsWith('/admin')
      ) {
        void api.revalidateBootstrap();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubscribe();
    };
  }, []);

  return (
    <ThemeProvider>
      <BrowserRouter>
        <PresenceProvider>
          <AppShell bootstrap={bootstrap} />
        </PresenceProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
