import { ArrowUp, ChevronUp, ListOrdered, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RadarModuleConfig, RadarModuleHealth, RadarModuleKey } from '../../lib/api';
import { localizeRadarText, RADAR_MODULE_EYEBROW } from './radarLocale';

interface RadarFloatingTocProps {
  modules: RadarModuleConfig[];
  health?: Record<string, RadarModuleHealth>;
  activeKey: RadarModuleKey | '';
  progressPct: number;
  showBackTop: boolean;
  onSelect: (key: RadarModuleKey) => void;
  onScrollTop: () => void;
}

export function RadarFloatingToc({
  modules,
  health,
  activeKey,
  progressPct,
  showBackTop,
  onSelect,
  onScrollTop,
}: RadarFloatingTocProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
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
  const currentShort = RADAR_MODULE_EYEBROW[currentMod.key] || localizeRadarText(currentMod.title);

  const widget = (
    <div ref={rootRef} className="radar-toc-root">
      {open && (
        <nav
          id={panelId}
          aria-label="雷达模块目录"
          className="radar-toc-panel absolute right-0 bottom-full mb-2.5 w-64 overflow-hidden sm:w-72"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div className="flex items-center gap-2 font-mono text-xs text-ink-dim">
              <span>模块目录</span>
              <span className="tabular-nums text-ink-muted">
                {currentNum} / {totalNum}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {showBackTop && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onScrollTop();
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
                >
                  <ArrowUp className="h-3 w-3" />
                  顶部
                </button>
              )}
              <button
                type="button"
                aria-label="收起模块目录"
                onClick={() => setOpen(false)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-dim transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <ul className="max-h-[60vh] overflow-y-auto p-1.5">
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
                      onSelect(m.key);
                    }}
                    className={`group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isActive
                        ? 'bg-accent-soft/85 font-medium text-ink'
                        : 'text-ink-muted hover:bg-surface-hover/70 hover:text-ink'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-3.5 w-0.5 shrink-0 rounded-full transition-colors ${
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
      )}

      <div className="flex items-center justify-end gap-2">
        {showBackTop && !open && (
          <button
            type="button"
            aria-label="回到页面顶部"
            title="回到顶部"
            onClick={onScrollTop}
            className="radar-toc-trigger flex h-9 w-9 items-center justify-center text-ink-muted hover:text-ink"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? '收起雷达模块目录' : '展开雷达模块目录'}
          onClick={() => setOpen((prev) => !prev)}
          className="radar-toc-trigger flex h-9 items-center gap-2 px-3.5 text-xs text-ink"
        >
          <ListOrdered className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="font-mono text-[11px] font-medium tabular-nums text-ink-muted">
            {currentNum}
            <span className="mx-0.5 text-ink-dim">/</span>
            {totalNum}
          </span>
          <span className="hidden max-w-[6.5rem] truncate text-ink min-[400px]:inline">
            {currentShort}
          </span>
          <ChevronUp
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 text-ink-dim transition-transform duration-150 ${
              open ? 'rotate-180 text-accent' : ''
            }`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 bottom-0 h-[2px] overflow-hidden rounded-full bg-line-subtle"
          >
            <span
              className="block h-full bg-accent transition-[width] duration-200"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </span>
        </button>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(widget, document.body);
  }
  return widget;
}
