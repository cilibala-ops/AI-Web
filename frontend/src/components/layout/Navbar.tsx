import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useTheme } from '../../lib/theme';
import type { SiteConfig } from '../../lib/api';
import { changelogIntent } from '../../lib/changelogRoute';
import { ThemeSwitcher, ThemeSwitcherMobile } from './ThemeSwitcher';

const navItems = [
  { to: '/', label: '首页' },
  { to: '/funds', label: 'QDII 限购' },
  { to: '/notes', label: '笔记' },
  { to: '/projects', label: '作品' },
  { to: '/changelog', label: '改动日志' },
];

function LiveClock() {
  const [clock, setClock] = useState('');

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString('zh-CN', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  return <span className="text-ink">{clock}</span>;
}

export function Navbar({ site }: { site: SiteConfig | null }) {
  const { themeId } = useTheme();
  const { pathname } = useLocation();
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
    if (themeId !== 'wormhole') {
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

    syncPill();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncPill) : null;
    ro?.observe(nav);
    window.addEventListener('resize', syncPill);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncPill);
    };
  }, [themeId, pathname]);

  return (
    <header className="site-navbar sticky top-0 z-50 border-b border-line bg-bg-header backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-8">
        <Link
          to="/"
          className="site-brand group flex items-baseline gap-3 text-base font-semibold tracking-[0.12em] text-ink"
        >
          {themeId === 'wormhole' && (
            <svg viewBox="0 0 42 42" className="h-8 w-8 shrink-0 drop-shadow-[0_0_7px_#61dafb47]" aria-hidden="true">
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
                <ellipse cx="21" cy="21" rx="17" ry="10.5" transform="rotate(-32 21 21)" stroke="url(#brandGradient)" strokeWidth="1.65"/>
                <ellipse cx="21" cy="21" rx="12.5" ry="7.4" transform="rotate(-32 21 21)" stroke="#7be8ff" strokeWidth="1.25" opacity=".8"/>
                <path d="M5 27C-1 12 24 1 34 9M37.3 15.5C42 30 18 42 8 33" stroke="url(#brandGold)" strokeWidth="1.35"/>
                <path d="M21 13.3C22 19.5 22.6 20.1 28.5 21 22.6 21.9 22 22.5 21 28.7 20 22.5 19.4 21.9 13.5 21 19.4 20.1 20 19.5 21 13.3Z" fill="#d3f9ff"/>
                <circle cx="34.4" cy="9.2" r="2.1" fill="#ffd27d"/>
              </g>
            </svg>
          )}
          <span>{site?.brand || 'YELLVEN'}</span>
          <span className="hidden text-xs font-normal tracking-wider text-ink-dim sm:inline">
            {site?.brandSub || '个人主页与归档'}
          </span>
        </Link>

        <nav ref={navRef} className="relative hidden h-full items-center md:flex">
          {themeId === 'wormhole' && (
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
                {...(item.to === '/changelog' && changelogIntent)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-full items-center border-l border-line-subtle px-5 text-sm transition-colors ${
                  active
                    ? 'bg-surface-2 font-medium text-ink'
                    : 'text-ink-muted hover:bg-surface hover:text-ink'
                }`}
              >
                <span>{item.label}</span>
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <ThemeSwitcher />

          <div className="hidden items-center gap-4 border-l border-line-subtle pl-4 font-mono text-xs tabular-nums text-ink-dim lg:flex">
            <span>{site?.location || '上海'}</span>
            <LiveClock />
          </div>

          <button
            type="button"
            aria-label="打开菜单"
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center border border-line text-ink md:hidden"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="max-h-[calc(100dvh-90px)] overflow-y-auto border-t border-line bg-bg md:hidden">
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                {...(item.to === '/changelog' && changelogIntent)}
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
          <ThemeSwitcherMobile />
        </div>
      )}
    </header>
  );
}
