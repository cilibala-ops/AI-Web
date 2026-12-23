import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, Orbit, Palette, Sun } from 'lucide-react';
import { useTheme, type ThemeDefinition } from '../../lib/theme';

function featuredFirst(themes: ThemeDefinition[]) {
  return [...themes].sort((a, b) => Number(b.id === 'wormhole') - Number(a.id === 'wormhole'));
}

function WormholeControls() {
  const {
    wormholeMode, wormholeBrightness, setWormholeMode, setWormholeBrightness,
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
        星云亮度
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
    </div>
  );
}

function MiniPreview({ item }: { item: ThemeDefinition }) {
  if (item.id === 'wormhole') {
    return (
      <div aria-hidden="true" className="wormhole-preview mb-2.5 flex h-9 w-full items-center px-3">
        <span className="font-mono text-[10px] tracking-[0.22em] text-[#7be8ff]">{item.enName}</span>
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
        <span
          className="block h-[3px] w-10"
          style={{ backgroundColor: ink, opacity: 0.9 }}
        />
        <span
          className="block h-[2px] w-6"
          style={{ backgroundColor: ink, opacity: 0.38 }}
        />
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label="切换站点皮肤"
        title="切换站点皮肤 (Alt+T)"
        className={`skin-trigger flex h-9 items-center gap-2 border px-2.5 text-xs transition-colors ${
          open
            ? 'border-accent bg-surface-2 text-ink'
            : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
        }`}
      >
        {themeId === 'wormhole' ? (
          <>
            <Orbit className="h-4 w-4" />
            <span className="hidden min-[370px]:inline">{theme.name}</span>
            <ChevronDown className="h-3 w-3" />
          </>
        ) : (
          <>
            <span
              className="relative flex h-3.5 w-3.5 items-center justify-center border border-line-strong"
              style={{ backgroundColor: theme.swatches[0] }}
            >
              <span
                className="h-1.5 w-1.5"
                style={{ backgroundColor: theme.swatches[2] }}
              />
            </span>
            <span className="hidden text-xs font-medium text-ink sm:inline">
              {theme.name}
            </span>
            <Palette className="h-3.5 w-3.5 text-ink-dim" />
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="选择皮肤主题"
          className="absolute -right-12 top-full z-50 mt-2 max-h-[calc(100dvh-96px)] w-[min(310px,90vw)] overflow-y-auto md:right-0 border border-line-strong bg-bg shadow-2xl sm:w-[364px]"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-ink-dim">
              <span>主题风格</span>
              <span>·</span>
              <span>{themes.length} 套皮肤</span>
            </div>
            <span className="border border-line px-1.5 py-0.5 font-mono text-xs text-ink-muted">
              Alt+T
            </span>
          </div>

          {themeId === 'wormhole' && <WormholeControls />}
          <div className="grid grid-cols-2 gap-2 p-3">
            {featuredFirst(themes).map((item) => {
              const active = item.id === themeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  aria-pressed={active}
                  className={`${item.id === 'wormhole' ? 'col-span-2' : ''} group flex min-w-0 flex-col border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-accent bg-surface-2'
                      : 'border-line bg-surface hover:border-line-strong hover:bg-surface-hover'
                  }`}
                >
                  <MiniPreview item={item} />

                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-ink">
                        {item.name}
                      </span>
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
      )}
    </div>
  );
}

export function ThemeSwitcherMobile({ onSelected }: { onSelected?: () => void }) {
  const { themeId, themes, setTheme } = useTheme();

  return (
    <div className="border-t border-line bg-surface px-5 py-4">
      <div className="mb-2.5 flex items-center justify-between text-xs text-ink-dim">
        <span>皮肤切换</span>
        <span>{themes.length} 套</span>
      </div>
      {themeId === 'wormhole' && <WormholeControls />}
      <div className="grid grid-cols-2 gap-2">
        {featuredFirst(themes).map((item) => {
          const active = item.id === themeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTheme(item.id);
                onSelected?.();
              }}
              aria-pressed={active}
              className={`${item.id === 'wormhole' ? 'col-span-2' : ''} flex items-center justify-between gap-2 border px-3 py-2 text-left text-xs transition-colors ${
                active
                  ? 'border-accent bg-surface-2 font-semibold text-ink'
                  : 'border-line bg-bg text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <span
                  className="flex h-3.5 w-3.5 shrink-0 items-center justify-center border border-line-strong"
                  style={{ backgroundColor: item.swatches[0] }}
                >
                  <span
                    className="h-1.5 w-1.5"
                    style={{ backgroundColor: item.swatches[2] }}
                  />
                </span>
                <span className="truncate">{item.name}</span>
              </span>
              {active && <Check className="h-3 w-3 shrink-0 text-accent" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
