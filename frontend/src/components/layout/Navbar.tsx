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
  Newspaper,
  Orbit,
  PieChart,
  Radar,
  ScanSearch,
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
  isSubChipActive,
  NAV_ENTRIES,
  type NavGroupDef,
  type NavIconKey,
} from './navConfig';
import { ThemeSwitcher } from './ThemeSwitcher';
import './navbar.css';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const NAV_ICONS: Record<NavIconKey, ComponentType<{ className?: string }>> = {
  funds: PieChart,
  radar: Radar,
  etf: BarChart3,
  stocks: ScanSearch,
  intel: Newspaper,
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

function PopoverOnlineBadge({ onNavigate }: { onNavigate: () => void }) {
  const { connected, onlineCount } = usePresence();
  return (
    <Link
      to="/lab?tab=globe"
      {...labGlobeIntent}
      onClick={onNavigate}
      className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-muted transition-colors hover:border-line-strong hover:text-ink lg:hidden"
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${connected ? 'bg-status-open' : 'bg-ink-dim'}`}
      />
      <span>{connected ? `${onlineCount} 人同频` : '离线'}</span>
    </Link>
  );
}

function BrandEmblem({ wormhole }: { wormhole: boolean }) {
  if (wormhole) {
    return (
      <svg
        viewBox="0 0 42 42"
        className="h-[26px] w-[26px] shrink-0 drop-shadow-[0_0_7px_#61dafb47] sm:h-8 sm:w-8"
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
    );
  }

  return (
    <svg viewBox="0 0 42 42" className="h-6 w-6 shrink-0 text-ink sm:hidden" aria-hidden="true">
      <g fill="none" strokeLinecap="round">
        <ellipse
          cx="21"
          cy="21"
          rx="16.5"
          ry="10"
          transform="rotate(-32 21 21)"
          stroke="currentColor"
          strokeOpacity="0.82"
          strokeWidth="1.7"
        />
        <ellipse
          cx="21"
          cy="21"
          rx="11.8"
          ry="6.8"
          transform="rotate(-32 21 21)"
          stroke="var(--accent)"
          strokeOpacity="0.7"
          strokeWidth="1.3"
        />
        <path
          d="M21 13.6C21.95 19.5 22.55 20.1 28.2 21 22.55 21.9 21.95 22.5 21 28.4 20.05 22.5 19.45 21.9 13.8 21 19.45 20.1 20.05 19.5 21 13.6Z"
          fill="currentColor"
        />
        <circle cx="34" cy="9.4" r="2.1" fill="var(--accent)" />
      </g>
    </svg>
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
  }, [pathname, search, clearCloseTimer]);

  // Grouped dropdown portal positioning (mobile capsule-aligned & desktop trigger-centered)
  useBrowserLayoutEffect(() => {
    if (!openGroupId) return;
    const popover = groupPopoverRef.current;
    const trigger = groupBtnRefs.current[openGroupId];
    const header = headerRef.current;
    if (!popover || !trigger || !header) return;

    let scrollRaf = 0;
    const positionPopover = () => {
      scrollRaf = 0;
      const vw = document.documentElement.clientWidth;
      const headerRect = header.getBoundingClientRect();

      if (vw < 640) {
        const margin = 10;
        const top = Math.round(headerRect.bottom + (wormhole ? 8 : 6));
        const left = Math.max(margin, Math.round(headerRect.left));
        const right = Math.min(vw - margin, Math.round(headerRect.right));
        popover.style.width = `${Math.max(260, right - left)}px`;
        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
        popover.style.maxHeight = `calc(100dvh - ${top + margin}px)`;
        return;
      }

      popover.style.width = '';
      const triggerRect = trigger.getBoundingClientRect();
      const margin = 12;
      const top = Math.round(headerRect.bottom + (wormhole ? 10 : 6));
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

  const brandLabel = site?.brand || '靠谱档案';
  const locationLabel = site?.location || '上海';

  return (
    <header
      ref={headerRef}
      className="site-navbar sticky top-0 z-50 border-b border-line bg-bg-header backdrop-blur-sm"
    >
      <div className="mx-auto flex h-12 max-w-[1280px] items-center justify-between gap-1.5 px-2.5 sm:h-14 sm:gap-3 sm:px-6 lg:px-8">
        <Link
          to="/"
          {...navRouteIntent('/')}
          aria-label={brandLabel}
          title={brandLabel}
          className="site-brand group flex shrink-0 items-center gap-2 text-base font-semibold tracking-[0.12em] text-ink sm:gap-2.5"
        >
          <BrandEmblem wormhole={wormhole} />
          <span className="sr-only sm:not-sr-only">{brandLabel}</span>
          <span className="hidden text-xs font-normal tracking-wider text-ink-dim min-[1340px]:inline">
            {site?.brandSub || '个人主页与归档'}
          </span>
        </Link>

        <nav
          ref={navRef}
          aria-label="主导航"
          className="site-primary-nav relative flex h-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:overflow-visible"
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

          {NAV_ENTRIES.map((entry) => {
            const active = isNavEntryActive(pathname, entry);
            const borderClass = 'sm:border-l sm:border-line-subtle';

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
                  className={`site-nav-item relative flex h-full shrink-0 items-center ${borderClass} whitespace-nowrap px-2 text-xs transition-colors sm:px-3 sm:text-[13px] lg:px-3.5 lg:text-sm xl:px-4 ${
                    entry.id === 'changelog' ? 'sm:border-r sm:border-line-subtle' : ''
                  } ${
                    active
                      ? 'bg-surface-2 font-medium text-ink'
                      : 'text-ink-muted hover:bg-surface hover:text-ink'
                  }`}
                >
                  {entry.mobileLabel ? (
                    <>
                      <span className="sm:hidden">{entry.mobileLabel}</span>
                      <span className="hidden sm:inline">
                        <span>{entry.label}</span>
                      </span>
                    </>
                  ) : (
                    <span>{entry.label}</span>
                  )}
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
                className={`site-nav-item relative flex h-full shrink-0 cursor-pointer items-center gap-0.5 ${borderClass} whitespace-nowrap px-2 text-xs transition-colors sm:gap-1 sm:px-3 sm:text-[13px] lg:px-3.5 lg:text-sm xl:px-4 ${
                  active
                    ? 'bg-surface-2 font-medium text-ink'
                    : isOpen
                      ? 'bg-surface text-ink'
                      : 'text-ink-muted hover:bg-surface hover:text-ink'
                }`}
              >
                <span>{group.label}</span>
                <ChevronDown
                  className={`h-3 w-3 shrink-0 opacity-75 transition-transform duration-200 sm:h-3.5 sm:w-3.5 ${
                    isOpen ? 'rotate-180 opacity-100' : ''
                  }`}
                  aria-hidden="true"
                />
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5 lg:gap-3">
          <OnlinePill />
          <ThemeSwitcher />

          <div className="hidden items-center gap-2.5 border-l border-line-subtle pl-3 font-mono text-xs tabular-nums text-ink-dim min-[1340px]:flex">
            <span>{locationLabel}</span>
            <LiveClock />
          </div>
        </div>
      </div>

      {/* Grouped dropdown popover portalled out of header backdrop root (all viewports) */}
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
            className={`nav-group-popover block ${
              activeOpenGroup.columns === 2 ? 'w-[min(456px,92vw)]' : 'w-[min(372px,92vw)]'
            } ${wormhole ? '' : 'rounded-xl'} p-2.5 sm:p-3`}
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-line-subtle px-2 pb-2 font-mono text-xs text-ink-dim">
              <div className="flex items-center gap-2">
                <span className="tracking-[0.14em]">{activeOpenGroup.eyebrow}</span>
                {activeOpenGroup.id === 'lab' && (
                  <PopoverOnlineBadge onNavigate={() => setOpenGroupId(null)} />
                )}
              </div>
              {activeOpenGroup.hubTo ? (
                <Link
                  to={activeOpenGroup.hubTo}
                  {...navRouteIntent(activeOpenGroup.hubTo)}
                  onClick={() => setOpenGroupId(null)}
                  className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-muted transition-colors hover:text-ink"
                >
                  <span>{activeOpenGroup.hubLabel || '查看全部'}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              ) : (
                <span className="shrink-0">共 {activeOpenGroup.items.length} 个频道</span>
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
                    className={`nav-popover-card ${wormhole ? '' : 'rounded-lg'} p-2 sm:p-2.5`}
                  >
                    <Link
                      to={item.to}
                      {...navRouteIntent(item.to)}
                      aria-current={itemActive ? 'page' : undefined}
                      onClick={() => setOpenGroupId(null)}
                      className="group flex items-start gap-2 sm:gap-2.5"
                    >
                      <span
                        className={`nav-popover-icon mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center sm:h-8 sm:w-8 ${
                          wormhole ? '' : 'rounded-md'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-1.5">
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
                        {activeOpenGroup.columns === 2 ? (
                          <>
                            <span className="mt-0.5 block truncate text-[11px] leading-snug text-ink-muted sm:hidden">
                              {item.shortDesc}
                            </span>
                            <span className="mt-0.5 hidden line-clamp-2 text-xs leading-snug text-ink-muted sm:block">
                              {item.desc}
                            </span>
                          </>
                        ) : (
                          <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-ink-muted">
                            {item.desc}
                          </span>
                        )}
                      </span>
                    </Link>

                    {item.chips && item.chips.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 pl-9 sm:pl-[42px]">
                        {item.chips.map((chip) => {
                          const chipActive = isSubChipActive(pathname, search, chip, item);
                          return (
                            <Link
                              key={chip.to}
                              to={chip.to}
                              {...navRouteIntent(chip.to)}
                              onClick={() => setOpenGroupId(null)}
                              className={`rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors sm:py-0.5 ${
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

      <TopProgressBar variant="navbar" />
    </header>
  );
}
