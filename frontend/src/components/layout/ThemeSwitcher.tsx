import { Check, ChevronDown, Moon, Orbit, Palette, Sun } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { prefetchMonochromeField } from '../../lib/routePrefetch';
import { isWormholeTheme, type ThemeDefinition, type ThemeId, useTheme } from '../../lib/theme';

function featuredRank(id: ThemeId) {
  if (id === 'wormhole') return 2;
  if (id === 'wormhole-void') return 1;
  return 0;
}

function featuredFirst(themes: ThemeDefinition[]) {
  return [...themes].sort((a, b) => featuredRank(b.id) - featuredRank(a.id));
}

function WormholeControls() {
  const {
    themeId,
    wormholeMode,
    wormholeBrightness,
    wormholeGlassTransparency,
    setWormholeMode,
    setWormholeBrightness,
    setWormholeGlassTransparency,
  } = useTheme();

  return (
    <div className="grid grid-cols-2 gap-2 border-b border-line p-3 text-xs">
      {(['immersive', 'reading'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={wormholeMode === mode}
          className="rounded-lg border border-line py-2 text-ink-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
          onClick={() => setWormholeMode(mode)}
        >
          {mode === 'immersive' ? '高氛围沉浸版' : '克制阅读版'}
        </button>
      ))}
      <label className="col-span-2 flex items-center gap-3 text-ink-body">
        {themeId === 'wormhole-void' ? '星光亮度' : '星云亮度'}
        <input
          className="min-w-0 flex-1 cursor-pointer accent-accent"
          type="range"
          min={10}
          max={100}
          step={5}
          value={wormholeBrightness}
          onChange={(event) => setWormholeBrightness(event.currentTarget.valueAsNumber)}
        />
        <output className="w-9 text-right font-mono text-accent">{wormholeBrightness}%</output>
      </label>
      <label className="col-span-2 flex items-center gap-3 text-ink-body">
        卡片透明度
        <input
          className="min-w-0 flex-1 cursor-pointer accent-accent"
          type="range"
          min={10}
          max={95}
          step={1}
          value={wormholeGlassTransparency}
          aria-valuetext={`${wormholeGlassTransparency}%`}
          onChange={(event) => setWormholeGlassTransparency(event.currentTarget.valueAsNumber)}
        />
        <output className="w-9 text-right font-mono text-accent">
          {wormholeGlassTransparency}%
        </output>
      </label>
    </div>
  );
}

function MiniPreview({ item }: { item: ThemeDefinition }) {
  if (item.id === 'wormhole' || item.id === 'wormhole-void') {
    return (
      <div
        aria-hidden="true"
        className={`${item.id === 'wormhole-void' ? 'wormhole-void-preview' : 'wormhole-preview'} mb-2.5 flex h-9 w-full items-center px-3`}
      >
        <span className="font-mono text-[10px] tracking-[0.22em] text-[#7be8ff]">
          {item.enName}
        </span>
      </div>
    );
  }
  const [bg, surface, accent, ink] = item.swatches;
  return (
    <div
      className="relative mb-2.5 flex h-9 w-full items-center justify-between overflow-hidden border px-2"
      style={{
        backgroundColor: bg,
        borderColor: item.mode === 'light' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)',
      }}
    >
      <div className="flex flex-col gap-1">
        <span className="block h-[3px] w-10" style={{ backgroundColor: ink, opacity: 0.9 }} />
        <span className="block h-[2px] w-6" style={{ backgroundColor: ink, opacity: 0.38 }} />
      </div>
      <div className="flex items-center gap-1.5">
        <span
          className="h-4 w-5 border"
          style={{
            backgroundColor: surface,
            borderColor: item.mode === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)',
          }}
        />
        <span className="h-3 w-3" style={{ backgroundColor: accent }} />
      </div>
    </div>
  );
}

export function ThemeSwitcher() {
  const { themeId, theme, themes, setTheme } = useTheme();
  const wormhole = isWormholeTheme(themeId);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const positionPopover = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;
      const { right, bottom } = trigger.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const margin = vw < 640 ? 10 : 12;
      const hostHeader = trigger.closest<HTMLElement>('.site-navbar, header');
      const anchorBottom = hostHeader ? hostHeader.getBoundingClientRect().bottom : bottom;
      const top = Math.round(anchorBottom + (wormhole ? (vw < 640 ? 8 : 10) : 6));
      const maxRight = vw - margin;
      const left = Math.max(margin, Math.min(right, maxRight) - popover.offsetWidth);
      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.maxHeight = `calc(100dvh - ${top + margin}px)`;
    };
    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, { passive: true });
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover);
    };
  }, [open, wormhole]);

  useEffect(() => {
    if (!open) return;
    popoverRef.current?.focus({ preventScroll: true });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onPointerEnter={prefetchMonochromeField}
        onFocus={prefetchMonochromeField}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="切换站点皮肤"
        title="切换站点皮肤 (Alt+T)"
        className={`skin-trigger flex h-8 w-8 items-center justify-center border p-0 text-xs transition-colors sm:h-9 sm:w-9 lg:w-auto lg:justify-start lg:gap-2 lg:px-2.5 ${
          open
            ? 'border-accent bg-surface-2 text-ink'
            : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
        }`}
      >
        {wormhole ? (
          <>
            <Orbit className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">{theme.name}</span>
            <ChevronDown className="hidden h-3 w-3 shrink-0 lg:inline" />
          </>
        ) : (
          <>
            <span
              className="relative hidden h-3.5 w-3.5 shrink-0 items-center justify-center border border-line-strong lg:flex"
              style={{ backgroundColor: theme.swatches[0] }}
            >
              <span className="h-1.5 w-1.5" style={{ backgroundColor: theme.swatches[2] }} />
            </span>
            <span className="hidden text-xs font-medium text-ink lg:inline">{theme.name}</span>
            <Palette className="h-4 w-4 shrink-0 text-ink-muted lg:h-3.5 lg:w-3.5 lg:text-ink-dim" />
          </>
        )}
      </button>

      {/* Escape the navbar's backdrop root so the glass samples the page. */}
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            tabIndex={-1}
            aria-label="选择皮肤主题"
            className="theme-switcher-popover fixed z-[60] flex w-[min(320px,calc(100vw-20px))] max-w-[calc(100%-20px)] flex-col overflow-hidden border border-line-strong bg-bg shadow-2xl sm:w-[364px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-line px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-ink-dim">
                <span>主题风格</span>
                <span>·</span>
                <span>{themes.length} 套皮肤</span>
              </div>
              <span className="hidden border border-line px-1.5 py-0.5 font-mono text-xs text-ink-muted sm:inline">
                Alt+T
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {wormhole && <WormholeControls />}
              <div className="grid grid-cols-2 gap-2 p-3">
                {featuredFirst(themes).map((item) => {
                  const active = item.id === themeId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTheme(item.id)}
                      aria-pressed={active}
                      className={`${isWormholeTheme(item.id) ? 'col-span-2' : ''} group flex min-w-0 flex-col border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-accent bg-surface-2'
                          : 'border-line bg-surface hover:border-line-strong hover:bg-surface-hover'
                      }`}
                    >
                      <MiniPreview item={item} />

                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-ink">{item.name}</span>
                          {item.mode === 'light' ? (
                            <Sun className="h-3 w-3 text-ink-faint" />
                          ) : (
                            <Moon className="h-3 w-3 text-ink-faint" />
                          )}
                        </div>
                        {active && (
                          <span className="flex h-4 w-4 items-center justify-center bg-accent text-accent-ink">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 max-w-full truncate text-xs text-ink-dim">
                        {item.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
