import { ArrowUp, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RadarModuleConfig, RadarModuleHealth, RadarModuleKey } from '../../lib/api';
import { localizeRadarText } from './radarLocale';

interface RadarFloatingTocProps {
  modules: RadarModuleConfig[];
  health?: Record<string, RadarModuleHealth>;
  activeKey: RadarModuleKey | '';
  showBackTop: boolean;
  onSelect: (key: RadarModuleKey) => void;
  onScrollTop: () => void;
}

export function RadarFloatingToc({
  modules,
  health,
  activeKey,
  showBackTop,
  onSelect,
  onScrollTop,
}: RadarFloatingTocProps) {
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

  if (modules.length === 0) return null;

  const activeIndex = Math.max(
    0,
    modules.findIndex((m) => m.key === activeKey)
  );
  const currentMod = modules[activeIndex] ?? modules[0];
  const currentNum = String(activeIndex + 1).padStart(2, '0');
  const totalNum = String(modules.length).padStart(2, '0');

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
      className="radar-toc-root"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {open && (
        <div className="absolute right-full top-1/2 -translate-y-1/2 pr-2.5">
          <nav
            id={panelId}
            aria-label="雷达模块目录"
            className="radar-toc-panel w-56 overflow-hidden sm:w-60"
          >
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-ink-dim">
                <span>目录</span>
                <span className="tabular-nums text-ink-muted">
                  {currentNum}/{totalNum}
                </span>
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
                  aria-label="收起模块目录"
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
              {modules.map((m, idx) => {
                const isActive = m.key === currentMod.key;
                const modHealth = health?.[m.key];
                const hasWarn = modHealth?.status === 'error' || modHealth?.status === 'stale';
                return (
                  <li key={m.key}>
                    <button
                      type="button"
                      aria-current={isActive ? 'location' : undefined}
                      onClick={() => {
                        setOpen(false);
                        setPinned(false);
                        onSelect(m.key);
                      }}
                      className={`group relative flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-accent-soft/85 font-medium text-ink'
                          : 'text-ink-muted hover:bg-surface-hover/70 hover:text-ink'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-3 w-0.5 shrink-0 rounded-full transition-colors ${
                          isActive ? 'bg-accent' : 'bg-transparent group-hover:bg-line-strong'
                        }`}
                      />
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? 'text-accent' : 'text-ink-dim'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{localizeRadarText(m.title)}</span>
                      {hasWarn && (
                        <span
                          title={modHealth?.status === 'error' ? '最近同步异常' : '数据延迟'}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            modHealth?.status === 'error' ? 'bg-danger' : 'bg-status-limited'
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
        aria-label={`雷达模块目录（当前 ${currentNum}/${totalNum}）`}
        onClick={toggleOpen}
        className="radar-toc-rail"
      >
        {modules.map((m) => (
          <span
            key={m.key}
            aria-hidden="true"
            data-active={m.key === currentMod.key ? 'true' : 'false'}
            className="radar-toc-tick"
          />
        ))}
      </button>

      {/* Mobile: flush right-edge micro tab */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`雷达模块目录（当前 ${currentNum}/${totalNum}）`}
        onClick={toggleOpen}
        className="radar-toc-mobile-handle"
      >
        {modules.map((m) => (
          <span
            key={m.key}
            aria-hidden="true"
            className={`block rounded-full transition-all ${
              m.key === currentMod.key ? 'h-[2px] w-3 bg-accent' : 'h-[1.5px] w-1.5 bg-ink-dim/55'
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
