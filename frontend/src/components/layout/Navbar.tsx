import { Menu, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import type { SiteConfig } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { labGlobeIntent, navRouteIntent } from '../../lib/routePrefetch';
import { isWormholeTheme, useTheme } from '../../lib/theme';
import { TopProgressBar } from './MotionPrimitives';
import { ThemeSwitcher, ThemeSwitcherMobile } from './ThemeSwitcher';

const navItems = [
  { to: '/', label: '首页' },
  { to: '/funds', label: 'QDII 限购' },
  { to: '/radar', label: '市场雷达' },
  { to: '/stocks', label: '个股研报' },
  { to: '/notes', label: '笔记' },
  { to: '/projects', label: '作品' },
  { to: '/lab', label: '实验室' },
  { to: '/changelog', label: '改动日志' },
];

function OnlinePill() {
  const { connected, onlineCount } = usePresence();
  return (
    <Link
      to="/lab?tab=globe"
      {...labGlobeIntent}
      title="访客星球"
      className="hidden w-[86px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink-muted hover:text-ink lg:flex"
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${connected ? 'bg-status-open' : 'bg-ink-dim'}`}
      />
      <span>{connected ? `${onlineCount} 人同频` : '离线'}</span>
    </Link>
  );
}

function formatClock() {
  return new Date().toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function LiveClock() {
  const [clock, setClock] = useState(formatClock);

  useEffect(() => {
    let timer: number | undefined;
    const tick = () => setClock(formatClock());
    const sync = () => {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
      if (!document.hidden) {
        tick();
        timer = window.setInterval(tick, 1000);
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      if (timer !== undefined) clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return <span className="inline-block w-[8ch] text-right text-ink">{clock}</span>;
}

export function Navbar({ site }: { site: SiteConfig | null }) {
  const { themeId } = useTheme();
  const location = useLocation();
  const { pathname } = location;
  const wormhole = isWormholeTheme(themeId);
  const headerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [navPill, setNavPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const isActive = (to: string) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

  useLayoutEffect(() => {
    if (wormhole) setOpen(false);
  }, [location, wormhole]);

  function dismissMenu() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const header = headerRef.current;
    if (!wormhole || !open || !menu || !header) return;

    let scrollRaf = 0;
    const position = () => {
      scrollRaf = 0;
      const { left, bottom, width } = header.getBoundingClientRect();
      menu.style.left = `${left}px`;
      menu.style.top = `${bottom + 10}px`;
      menu.style.width = `${width}px`;
      menu.style.maxHeight = `calc(100dvh - ${bottom + 22}px)`;
    };
    const onScroll = () => {
      if (!scrollRaf) scrollRaf = window.requestAnimationFrame(position);
    };
    const close = () => setOpen(false);
    const onOutside = (event: Event) => {
      const target = event.target as Node;
      if (!menu.contains(target) && !triggerRef.current?.contains(target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissMenu();
      } else if (event.key === 'Tab') {
        // Restore the disclosure's place in the tab order across the portal.
        const items = menu.querySelectorAll('a, button, input');
        if (event.shiftKey && event.target === items[0]) {
          event.preventDefault();
          dismissMenu();
        } else if (!event.shiftKey && event.target === items[items.length - 1]) {
          dismissMenu();
        }
      }
    };

    position();
    menu.querySelector('a')?.focus({ preventScroll: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('focusin', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, wormhole]);

  useLayoutEffect(() => {
    if (!wormhole) {
      setNavPill((prev) => (prev.ready ? { left: 0, width: 0, ready: false } : prev));
      return;
    }
    const nav = navRef.current;
    if (!nav) return;

    const syncPill = () => {
      const activeEl = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!activeEl) {
        setNavPill((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      setNavPill({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        ready: true,
      });
    };

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncPill);
      ro.observe(nav);
      return () => ro.disconnect();
    }
    syncPill();
    window.addEventListener('resize', syncPill);
    return () => window.removeEventListener('resize', syncPill);
  }, [themeId, pathname]);

  const mobileItems = open && (
    <>
      {navItems.map((item) => {
        const active = isActive(item.to);
        return (
          <Link
            key={item.to}
            to={item.to}
            {...navRouteIntent(item.to)}
            aria-current={active ? 'page' : undefined}
            onClick={() => setOpen(false)}
            className={`flex items-center justify-between border-b border-line-subtle px-5 py-3.5 text-sm ${
              active ? 'bg-surface-2 font-medium text-ink' : 'text-ink-muted'
            }`}
          >
            <span>{item.label}</span>
          </Link>
        );
      })}
      <ThemeSwitcherMobile onSelected={wormhole ? dismissMenu : undefined} />
    </>
  );

  return (
    <header
      ref={headerRef}
      className="site-navbar sticky top-0 z-50 border-b border-line bg-bg-header backdrop-blur-sm"
    >
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-8">
        <Link
          to="/"
          className="site-brand group flex items-baseline gap-3 text-base font-semibold tracking-[0.12em] text-ink"
        >
          {wormhole && (
            <svg
              viewBox="0 0 42 42"
              className="h-8 w-8 shrink-0 drop-shadow-[0_0_7px_#61dafb47]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="brandGradient" x2="1" y2="1">
                  <stop stopColor="#f6fcff" />
                  <stop offset=".53" stopColor="#7be8ff" />
                  <stop offset="1" stopColor="#577bff" />
                </linearGradient>
                <linearGradient id="brandGold">
                  <stop stopColor="#ffd27d" />
                  <stop offset="1" stopColor="#ffad59" stopOpacity=".18" />
                </linearGradient>
              </defs>
              <g fill="none" strokeLinecap="round">
                <ellipse
                  cx="21"
                  cy="21"
                  rx="17"
                  ry="10.5"
                  transform="rotate(-32 21 21)"
                  stroke="url(#brandGradient)"
                  strokeWidth="1.65"
                />
                <ellipse
                  cx="21"
                  cy="21"
                  rx="12.5"
                  ry="7.4"
                  transform="rotate(-32 21 21)"
                  stroke="#7be8ff"
                  strokeWidth="1.25"
                  opacity=".8"
                />
                <path
                  d="M5 27C-1 12 24 1 34 9M37.3 15.5C42 30 18 42 8 33"
                  stroke="url(#brandGold)"
                  strokeWidth="1.35"
                />
                <path
                  d="M21 13.3C22 19.5 22.6 20.1 28.5 21 22.6 21.9 22 22.5 21 28.7 20 22.5 19.4 21.9 13.5 21 19.4 20.1 20 19.5 21 13.3Z"
                  fill="#d3f9ff"
                />
                <circle cx="34.4" cy="9.2" r="2.1" fill="#ffd27d" />
              </g>
            </svg>
          )}
          <span>{site?.brand || 'YELLVEN'}</span>
          <span className="hidden text-xs font-normal tracking-wider text-ink-dim xl:inline">
            {site?.brandSub || '个人主页与归档'}
          </span>
        </Link>

        <nav ref={navRef} className="relative hidden h-full items-center lg:flex">
          {wormhole && (
            <span
              aria-hidden="true"
              className="wormhole-nav-pill"
              data-ready={navPill.ready ? 'true' : 'false'}
              style={{
                transform: `translate3d(${navPill.left}px, -50%, 0)`,
                width: `${navPill.width}px`,
              }}
            />
          )}
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                {...navRouteIntent(item.to)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-full items-center border-l border-line-subtle whitespace-nowrap px-3 text-sm transition-colors xl:px-4 ${
                  active
                    ? 'bg-surface-2 font-medium text-ink'
                    : 'text-ink-muted hover:bg-surface hover:text-ink'
                }`}
              >
                <span>{item.label}</span>
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <OnlinePill />
          <ThemeSwitcher />

          <div className="hidden items-center gap-4 border-l border-line-subtle pl-4 font-mono text-xs tabular-nums text-ink-dim xl:flex">
            <span>{site?.location || '上海'}</span>
            <LiveClock />
          </div>

          <button
            type="button"
            ref={triggerRef}
            aria-label={wormhole && open ? '关闭菜单' : '打开菜单'}
            aria-expanded={wormhole ? open : undefined}
            aria-controls={wormhole && open ? 'wormhole-mobile-menu' : undefined}
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center border border-line text-ink lg:hidden"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open &&
        (wormhole ? (
          createPortal(
            <div ref={menuRef} id="wormhole-mobile-menu" className="wormhole-mobile-menu lg:hidden">
              <nav
                aria-label="移动导航"
                className="max-h-[inherit] overflow-y-auto overscroll-contain rounded-[inherit]"
              >
                {mobileItems}
              </nav>
            </div>,
            document.body
          )
        ) : (
          <div className="max-h-[calc(100dvh-90px)] overflow-y-auto border-t border-line bg-bg lg:hidden">
            {mobileItems}
          </div>
        ))}

      <TopProgressBar variant="navbar" />
    </header>
  );
}
