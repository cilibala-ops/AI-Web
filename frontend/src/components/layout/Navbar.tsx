import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChartCandlestick,
  ChartSpline,
  ChevronDown,
  Code2,
  Globe2,
  Layers3,
  Menu,
  Orbit,
  PieChart,
  Radar,
  ScanSearch,
  X,
} from 'lucide-react';
import {
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import type { SiteConfig } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { labGlobeIntent, navRouteIntent } from '../../lib/routePrefetch';
import { isWormholeTheme, useTheme } from '../../lib/theme';
import { TopProgressBar } from './MotionPrimitives';
import {
  isGroupItemActive,
  isNavEntryActive,
  isNavPathActive,
  isSubChipActive,
  MOBILE_NAV_SECTIONS,
  NAV_ENTRIES,
  type NavGroupDef,
  type NavIconKey,
} from './navConfig';
import { ThemeSwitcher, ThemeSwitcherMobile } from './ThemeSwitcher';
import './navbar.css';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const NAV_ICONS: Record<NavIconKey, ComponentType<{ className?: string }>> = {
  funds: PieChart,
  radar: Radar,
  etf: BarChart3,
  stocks: ScanSearch,
  notes: BookOpen,
  projects: Code2,
  globe: Globe2,
  ndx: ChartSpline,
  glass: Layers3,
  kline: ChartCandlestick,
  changelog: Orbit,
};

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

function OnlineStatusMobile({
  locationLabel,
  onNavigate,
}: {
  locationLabel: string;
  onNavigate: () => void;
}) {
  const { connected, onlineCount } = usePresence();
  return (
    <Link
      to="/lab?tab=globe"
      {...labGlobeIntent}
      onClick={onNavigate}
      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-xs tabular-nums text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${connected ? 'bg-status-open' : 'bg-ink-dim'}`}
      />
      <span>{connected ? `${onlineCount} 人同频` : '离线'}</span>
      <span className="text-ink-dim">·</span>
      <span className="text-ink-dim">{locationLabel}</span>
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
  const { pathname, search } = location;
  const wormhole = isWormholeTheme(themeId);
  const headerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const navRef = useRef<HTMLElement>(null);
  const groupBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const groupPopoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const hoverOpenedRef = useRef<{ id: NavGroupDef['id']; at: number } | null>(null);
  const [openGroupId, setOpenGroupId] = useState<NavGroupDef['id'] | null>(null);

  const [navPill, setNavPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = undefined;
    }
  }, []);

  const scheduleCloseGroup = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenGroupId(null);
    }, 140);
  }, [clearCloseTimer]);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  useBrowserLayoutEffect(() => {
    clearCloseTimer();
    setOpenGroupId(null);
    setOpen(false);
  }, [pathname, search, clearCloseTimer]);

  function dismissMenu() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  // Mobile wormhole portal menu positioning & keyboard trap
  useBrowserLayoutEffect(() => {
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
        const items = menu.querySelectorAll<HTMLElement>('a, button, input');
        if (!items.length) return;
        if (event.shiftKey && event.target === items[0]) {
          event.preventDefault();
          dismissMenu();
        } else if (!event.shiftKey && event.target === items[items.length - 1]) {
          dismissMenu();
        }
      }
    };

    position();
    menu.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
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

  // Desktop grouped dropdown portal positioning, outside click & Tab order bridge
  useBrowserLayoutEffect(() => {
    if (!openGroupId) return;
    const popover = groupPopoverRef.current;
    const trigger = groupBtnRefs.current[openGroupId];
    const header = headerRef.current;
    if (!popover || !trigger || !header) return;

    let scrollRaf = 0;
    const positionPopover = () => {
      scrollRaf = 0;
      if (window.innerWidth < 1024) {
        setOpenGroupId(null);
        return;
      }
      const triggerRect = trigger.getBoundingClientRect();
      const headerRect = header.getBoundingClientRect();
      const margin = 12;
      const top = Math.round(headerRect.bottom + (wormhole ? 10 : 6));
      const vw = document.documentElement.clientWidth;
      const popW = popover.offsetWidth;
      const idealLeft = triggerRect.left + triggerRect.width / 2 - popW / 2;
      const left = Math.round(Math.max(margin, Math.min(idealLeft, vw - margin - popW)));
      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.maxHeight = `calc(100dvh - ${top + margin}px)`;
    };

    const onScroll = () => {
      if (!scrollRaf) scrollRaf = window.requestAnimationFrame(positionPopover);
    };

    const onOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popover.contains(target)) return;
      if (Object.values(groupBtnRefs.current).some((btn) => btn?.contains(target))) return;
      setOpenGroupId(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpenGroupId(null);
        trigger.focus({ preventScroll: true });
        return;
      }
      if (event.key !== 'Tab') return;

      const popItems = Array.from(popover.querySelectorAll<HTMLElement>('a, button'));
      if (!popItems.length) return;

      // Bridge forward Tab from trigger directly into the portalled popover
      if (!event.shiftKey && event.target === trigger) {
        event.preventDefault();
        popItems[0].focus({ preventScroll: true });
        return;
      }
      // Bridge Shift+Tab from first popover item back to trigger
      if (event.shiftKey && event.target === popItems[0]) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
        return;
      }
      // Bridge forward Tab from last popover item back to the next header element
      if (!event.shiftKey && event.target === popItems[popItems.length - 1]) {
        const headerFocusables = Array.from(
          header.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
        ).filter((el) => el.offsetParent !== null);
        const idx = headerFocusables.indexOf(trigger);
        setOpenGroupId(null);
        if (idx !== -1 && headerFocusables[idx + 1]) {
          event.preventDefault();
          headerFocusables[idx + 1].focus({ preventScroll: true });
        }
      }
    };

    positionPopover();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', positionPopover);
    document.addEventListener('pointerdown', onOutsidePointer);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', positionPopover);
      document.removeEventListener('pointerdown', onOutsidePointer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openGroupId, wormhole]);

  // Wormhole top-level sliding active capsule measurement
  useBrowserLayoutEffect(() => {
    if (!wormhole) {
      setNavPill((prev) => (prev.ready ? { left: 0, width: 0, ready: false } : prev));
      return;
    }
    const nav = navRef.current;
    if (!nav) return;

    const syncPill = () => {
      const activeEl = nav.querySelector<HTMLElement>('[data-nav-active="true"]');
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
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncPill);
      ro.observe(nav);
      const activeEl = nav.querySelector<HTMLElement>('[data-nav-active="true"]');
      if (activeEl) ro.observe(activeEl);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncPill);
    return () => window.removeEventListener('resize', syncPill);
  }, [themeId, pathname, wormhole]);

  const activeOpenGroup =
    openGroupId !== null
      ? (NAV_ENTRIES.find(
          (entry): entry is Extract<(typeof NAV_ENTRIES)[number], { type: 'group' }> =>
            entry.type === 'group' && entry.group.id === openGroupId
        )?.group ?? null)
      : null;

  const homeActive = isNavPathActive(pathname, '/');
  const closeMobile = () => setOpen(false);
  const locationLabel = site?.location || '上海';

  const mobileItems = open && (
    <div className="divide-y divide-line-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <Link
          to="/"
          {...navRouteIntent('/')}
          aria-current={homeActive ? 'page' : undefined}
          onClick={closeMobile}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs transition-colors ${
            homeActive
              ? 'border-accent bg-surface-2 font-semibold text-ink'
              : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          <span>首页</span>
        </Link>
        <OnlineStatusMobile locationLabel={locationLabel} onNavigate={closeMobile} />
      </div>

      <div className="space-y-3.5 px-4 py-3.5">
        {MOBILE_NAV_SECTIONS.map((section) => (
          <div key={section.id}>
            <div className="mb-1.5 font-mono text-[11px] tracking-[0.14em] text-ink-dim">
              {section.eyebrow}
            </div>
            <div
              className={
                section.columns === 3
                  ? 'grid grid-cols-2 gap-2 min-[460px]:grid-cols-3'
                  : 'grid grid-cols-2 gap-2'
              }
            >
              {section.items.map((item, idx) => {
                const active = isNavPathActive(pathname, item.to);
                const Icon = NAV_ICONS[item.icon];
                const spanFullOnNarrow =
                  section.columns === 3 &&
                  section.items.length % 2 === 1 &&
                  idx === section.items.length - 1;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    {...navRouteIntent(item.to)}
                    aria-current={active ? 'page' : undefined}
                    onClick={closeMobile}
                    className={`${spanFullOnNarrow ? 'col-span-2 min-[460px]:col-span-1' : ''} flex flex-col justify-between gap-1 rounded-xl border px-3 py-2.5 transition-colors ${
                      active
                        ? 'border-accent bg-surface-2 text-ink'
                        : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`truncate text-xs ${
                          active ? 'font-semibold text-ink' : 'font-medium text-ink'
                        }`}
                      >
                        {item.label}
                      </span>
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active
                            ? 'text-accent'
                            : item.featured
                              ? 'text-status-limited'
                              : 'text-ink-dim'
                        }`}
                      />
                    </div>
                    <span className="truncate text-[11px] text-ink-dim">{item.shortDesc}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <ThemeSwitcherMobile onSelected={wormhole ? dismissMenu : undefined} />
    </div>
  );

  return (
    <header
      ref={headerRef}
      className="site-navbar sticky top-0 z-50 border-b border-line bg-bg-header backdrop-blur-sm"
    >
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-8">
        <Link
          to="/"
          {...navRouteIntent('/')}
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
          <span className="hidden text-xs font-normal tracking-wider text-ink-dim min-[1340px]:inline">
            {site?.brandSub || '个人主页与归档'}
          </span>
        </Link>

        <nav
          ref={navRef}
          aria-label="主导航"
          className="relative hidden h-full items-center lg:flex"
        >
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

          {NAV_ENTRIES.map((entry, index) => {
            const active = isNavEntryActive(pathname, entry);
            const borderClass =
              index === 0 ? 'border-l border-line-subtle' : 'border-l border-line-subtle';

            if (entry.type === 'link') {
              return (
                <Link
                  key={entry.id}
                  to={entry.to}
                  {...navRouteIntent(entry.to)}
                  aria-current={active ? 'page' : undefined}
                  data-nav-active={active ? 'true' : undefined}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse' && openGroupId) {
                      scheduleCloseGroup();
                    }
                  }}
                  className={`site-nav-item relative flex h-full items-center ${borderClass} whitespace-nowrap px-3.5 text-sm transition-colors xl:px-4 ${
                    entry.id === 'changelog' ? 'border-r border-line-subtle' : ''
                  } ${
                    active
                      ? 'bg-surface-2 font-medium text-ink'
                      : 'text-ink-muted hover:bg-surface hover:text-ink'
                  }`}
                >
                  <span>{entry.label}</span>
                  {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />}
                </Link>
              );
            }

            const { group } = entry;
            const isOpen = openGroupId === group.id;
            const popoverId = `nav-group-popover-${group.id}`;

            return (
              <button
                key={group.id}
                ref={(el) => {
                  groupBtnRefs.current[group.id] = el;
                }}
                type="button"
                aria-expanded={isOpen}
                aria-haspopup="true"
                aria-controls={isOpen ? popoverId : undefined}
                data-nav-active={active ? 'true' : undefined}
                data-group-open={isOpen ? 'true' : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') {
                    clearCloseTimer();
                    setOpenGroupId((prev) => {
                      if (prev !== group.id) {
                        hoverOpenedRef.current = { id: group.id, at: Date.now() };
                      }
                      return group.id;
                    });
                  }
                }}
                onPointerLeave={(event) => {
                  if (event.pointerType === 'mouse') {
                    scheduleCloseGroup();
                  }
                }}
                onClick={() => {
                  clearCloseTimer();
                  const recentHover =
                    hoverOpenedRef.current?.id === group.id &&
                    Date.now() - hoverOpenedRef.current.at < 500;
                  hoverOpenedRef.current = null;
                  if (recentHover && openGroupId === group.id) {
                    return;
                  }
                  setOpenGroupId((prev) => (prev === group.id ? null : group.id));
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    clearCloseTimer();
                    setOpenGroupId(group.id);
                    window.requestAnimationFrame(() => {
                      groupPopoverRef.current
                        ?.querySelector<HTMLElement>('a, button')
                        ?.focus({ preventScroll: true });
                    });
                  }
                }}
                className={`site-nav-item relative flex h-full cursor-pointer items-center gap-1 ${borderClass} whitespace-nowrap px-3.5 text-sm transition-colors xl:px-4 ${
                  active
                    ? 'bg-surface-2 font-medium text-ink'
                    : isOpen
                      ? 'bg-surface text-ink'
                      : 'text-ink-muted hover:bg-surface hover:text-ink'
                }`}
              >
                <span>{group.label}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 opacity-75 transition-transform duration-200 ${
                    isOpen ? 'rotate-180 opacity-100' : ''
                  }`}
                  aria-hidden="true"
                />
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <OnlinePill />
          <ThemeSwitcher />

          <div className="hidden items-center gap-2.5 border-l border-line-subtle pl-3 font-mono text-xs tabular-nums text-ink-dim min-[1340px]:flex">
            <span>{locationLabel}</span>
            <LiveClock />
          </div>

          <button
            type="button"
            ref={triggerRef}
            aria-label={open ? '关闭菜单' : '打开菜单'}
            aria-expanded={open}
            aria-controls={wormhole && open ? 'wormhole-mobile-menu' : undefined}
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center border border-line text-ink lg:hidden"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Desktop grouped dropdown popover portalled out of header backdrop root */}
      {activeOpenGroup &&
        createPortal(
          <div
            ref={groupPopoverRef}
            id={`nav-group-popover-${activeOpenGroup.id}`}
            aria-label={`${activeOpenGroup.label}导航菜单`}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') clearCloseTimer();
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') scheduleCloseGroup();
            }}
            className={`nav-group-popover hidden lg:block ${
              activeOpenGroup.columns === 2 ? 'w-[min(456px,92vw)]' : 'w-[min(372px,92vw)]'
            } ${wormhole ? '' : 'rounded-xl'} p-3`}
          >
            <div className="mb-2 flex items-center justify-between border-b border-line-subtle px-2 pb-2 font-mono text-xs text-ink-dim">
              <span className="tracking-[0.14em]">{activeOpenGroup.eyebrow}</span>
              {activeOpenGroup.hubTo ? (
                <Link
                  to={activeOpenGroup.hubTo}
                  {...navRouteIntent(activeOpenGroup.hubTo)}
                  onClick={() => setOpenGroupId(null)}
                  className="inline-flex items-center gap-1 text-xs text-ink-muted transition-colors hover:text-ink"
                >
                  <span>{activeOpenGroup.hubLabel || '查看全部'}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              ) : (
                <span>共 {activeOpenGroup.items.length} 个频道</span>
              )}
            </div>

            <div
              className={
                activeOpenGroup.columns === 2 ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col gap-1'
              }
            >
              {activeOpenGroup.items.map((item) => {
                const itemActive = isGroupItemActive(pathname, search, item, activeOpenGroup);
                const Icon = NAV_ICONS[item.icon];
                return (
                  <div
                    key={item.to}
                    data-active={itemActive ? 'true' : undefined}
                    className={`nav-popover-card ${wormhole ? '' : 'rounded-lg'} p-2.5`}
                  >
                    <Link
                      to={item.to}
                      {...navRouteIntent(item.to)}
                      aria-current={itemActive ? 'page' : undefined}
                      onClick={() => setOpenGroupId(null)}
                      className="group flex items-start gap-2.5"
                    >
                      <span
                        className={`nav-popover-icon mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center ${
                          wormhole ? '' : 'rounded-md'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-ink">
                            {item.label}
                          </span>
                          {itemActive ? (
                            <span className="shrink-0 font-mono text-[11px] text-accent">当前</span>
                          ) : (
                            <ArrowRight
                              className="h-3.5 w-3.5 shrink-0 text-ink-dim opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-ink-muted">
                          {item.desc}
                        </span>
                      </span>
                    </Link>

                    {item.chips && item.chips.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 pl-[42px]">
                        {item.chips.map((chip) => {
                          const chipActive = isSubChipActive(pathname, search, chip, item);
                          return (
                            <Link
                              key={chip.to}
                              to={chip.to}
                              {...navRouteIntent(chip.to)}
                              onClick={() => setOpenGroupId(null)}
                              className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                                chipActive
                                  ? 'border-accent bg-accent-soft font-medium text-ink'
                                  : 'border-line text-ink-muted hover:border-line-strong hover:text-ink'
                              }`}
                            >
                              {chip.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}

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
            <nav aria-label="移动导航">{mobileItems}</nav>
          </div>
        ))}

      <TopProgressBar variant="navbar" />
    </header>
  );
}
