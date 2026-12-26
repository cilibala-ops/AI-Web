import { ArrowUp, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildRailTicks, resolveActiveTocKey, type TocItem } from './floatingTocMath';
import './floating-toc.css';

export type { TocItem } from './floatingTocMath';

export interface SectionScrollSpyResult {
  activeKey: string;
  showBackTop: boolean;
  scrollToKey: (key: string) => void;
  scrollToTop: () => void;
}

/**
 * Tracks the currently active section on scroll and provides smooth offset-aware scrolling.
 * Disabled cleanly when `enabled` is false or `items` is empty.
 */
export function useSectionScrollSpy(
  items: readonly TocItem[],
  options: { enabled?: boolean; backTopThreshold?: number } = {}
): SectionScrollSpyResult {
  const enabled = options.enabled ?? true;
  const backTopThreshold = options.backTopThreshold ?? 360;
  const [activeKey, setActiveKey] = useState<string>(() => items[0]?.key ?? '');
  const [showBackTop, setShowBackTop] = useState(false);
  const scrollLockUntilRef = useRef(0);

  const targetIdMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.key, item.targetId ?? item.key);
    }
    return map;
  }, [items]);

  const scrollToKey = useCallback(
    (key: string) => {
      setActiveKey(key);
      scrollLockUntilRef.current = Date.now() + 900;
      if (typeof document === 'undefined' || typeof window === 'undefined') return;
      const targetId = targetIdMap.get(key) ?? key;
      const el = document.getElementById(targetId);
      if (!el) return;
      const navBottom =
        document.querySelector<HTMLElement>('.site-navbar')?.getBoundingClientRect().bottom ?? 64;
      const offset = Math.max(64, Math.round(navBottom) + 12);
      const targetTop = window.scrollY + el.getBoundingClientRect().top - offset;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    },
    [targetIdMap]
  );

  const scrollToTop = useCallback(() => {
    scrollLockUntilRef.current = Date.now() + 900;
    setActiveKey(items[0]?.key ?? '');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [items]);

  useEffect(() => {
    if (!enabled || items.length === 0) return;

    let rafId = 0;
    const syncScroll = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      const vh = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      setShowBackTop(scrollY > backTopThreshold);

      if (Date.now() < scrollLockUntilRef.current) return;

      const samples = items
        .map((item) => {
          const el = document.getElementById(item.targetId ?? item.key);
          if (!el) return null;
          return { key: item.key, top: el.getBoundingClientRect().top };
        })
        .filter((sample): sample is { key: string; top: number } => sample !== null);

      const atBottom = scrollY + vh >= docHeight - 24;
      const triggerOffset = Math.min(240, Math.max(180, Math.round(vh * 0.25)));
      const nextActive = resolveActiveTocKey(samples, { triggerOffset, atBottom });
      if (nextActive) {
        setActiveKey((prev) => (prev === nextActive ? prev : nextActive));
      } else if (items[0]) {
        setActiveKey((prev) => (items.some((item) => item.key === prev) ? prev : items[0].key));
      }
    };

    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(syncScroll);
    };

    syncScroll();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [enabled, items, backTopThreshold]);

  const resolvedActiveKey = items.some((item) => item.key === activeKey)
    ? activeKey
    : (items[0]?.key ?? '');

  return {
    activeKey: resolvedActiveKey,
    showBackTop,
    scrollToKey,
    scrollToTop,
  };
}

export interface FloatingTocProps {
  items: readonly TocItem[];
  ariaLabel?: string;
  /** Hide above 1024px when the page already provides a sticky desktop TOC sidebar */
  hideAboveLg?: boolean;
  /** Optional controlled state (e.g. when page KPI cards share scroll-spy with the capsule) */
  activeKey?: string;
  showBackTop?: boolean;
  onSelect?: (key: string) => void;
  onScrollTop?: () => void;
}

export function FloatingToc({
  items,
  ariaLabel = '页面目录',
  hideAboveLg = false,
  activeKey: controlledActiveKey,
  showBackTop: controlledShowBackTop,
  onSelect: controlledOnSelect,
  onScrollTop: controlledOnScrollTop,
}: FloatingTocProps) {
  const isControlled =
    controlledActiveKey !== undefined &&
    controlledOnSelect !== undefined &&
    controlledOnScrollTop !== undefined;
  const spy = useSectionScrollSpy(items, { enabled: !isControlled });

  const activeKey = isControlled ? controlledActiveKey : spy.activeKey;
  const showBackTop = isControlled ? Boolean(controlledShowBackTop) : spy.showBackTop;
  const onSelect = isControlled ? controlledOnSelect : spy.scrollToKey;
  const onScrollTop = isControlled ? controlledOnScrollTop : spy.scrollToTop;

  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const panelId = useId();

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setPinned(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setPinned(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === activeKey)
  );
  const currentItem = items[activeIndex] ?? items[0];
  const progressText = `${activeIndex + 1}/${items.length}`;
  const railTicks = buildRailTicks(items, currentItem.key);

  const handleMouseEnter = () => {
    if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
    clearCloseTimer();
    setOpen(true);
  };

  const handleMouseLeave = () => {
    if (pinned) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 160);
  };

  const toggleOpen = () => {
    clearCloseTimer();
    if (open && !pinned) {
      setPinned(true);
      return;
    }
    const next = !open;
    setOpen(next);
    setPinned(next);
  };

  const widget = (
    <div
      ref={rootRef}
      className={
        hideAboveLg ? 'floating-toc-root floating-toc-root--below-lg' : 'floating-toc-root'
      }
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {open && (
        <div className="absolute right-full top-1/2 -translate-y-1/2 pr-2.5">
          <nav
            id={panelId}
            aria-label={ariaLabel}
            className="floating-toc-panel w-56 overflow-hidden sm:w-60"
          >
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-ink-dim">
                <span>目录</span>
                <span className="tabular-nums text-ink-muted">{progressText}</span>
              </div>
              <div className="flex items-center gap-0.5">
                {showBackTop && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setPinned(false);
                      onScrollTop();
                    }}
                    className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[11px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
                  >
                    <ArrowUp className="h-3 w-3" />
                    顶部
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`收起${ariaLabel}`}
                  onClick={() => {
                    setOpen(false);
                    setPinned(false);
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-md text-ink-dim transition-colors hover:bg-surface-hover hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>

            <ul className="max-h-[60vh] overflow-y-auto p-1">
              {items.map((item) => {
                const isActive = item.key === currentItem.key;
                const isNested = item.level === 3;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={isActive ? 'location' : undefined}
                      onClick={() => {
                        setOpen(false);
                        setPinned(false);
                        onSelect(item.key);
                      }}
                      className={`group relative flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left transition-colors ${
                        isNested ? 'pl-4 text-[11px]' : 'pl-2 text-xs'
                      } ${
                        isActive
                          ? 'bg-accent-soft/85 font-medium text-ink'
                          : isNested
                            ? 'text-ink-dim hover:bg-surface-hover/70 hover:text-ink'
                            : 'text-ink-muted hover:bg-surface-hover/70 hover:text-ink'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-3 w-0.5 shrink-0 rounded-full transition-colors ${
                          isActive ? 'bg-accent' : 'bg-transparent group-hover:bg-line-strong'
                        }`}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.statusTone && (
                        <span
                          title={item.statusTitle}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            item.statusTone === 'error' ? 'bg-danger' : 'bg-status-limited'
                          }`}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      )}

      {/* Desktop: ultra-minimal right-edge vertical tick rail */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${ariaLabel}（当前 ${progressText}）`}
        onClick={toggleOpen}
        className="floating-toc-rail"
      >
        {railTicks.map((tick) => (
          <span
            key={tick.key}
            aria-hidden="true"
            data-active={tick.active ? 'true' : 'false'}
            className="floating-toc-tick"
          />
        ))}
      </button>

      {/* Mobile: flush right-edge micro tab */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${ariaLabel}（当前 ${progressText}）`}
        onClick={toggleOpen}
        className="floating-toc-mobile-handle"
      >
        {railTicks.map((tick) => (
          <span
            key={tick.key}
            aria-hidden="true"
            className={`block rounded-full transition-all ${
              tick.active ? 'h-[2px] w-3 bg-accent' : 'h-[1.5px] w-1.5 bg-ink-dim/55'
            }`}
          />
        ))}
      </button>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(widget, document.body);
  }
  return widget;
}
