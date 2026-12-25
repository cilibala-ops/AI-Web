import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { isWormholeTheme, useTheme } from '../../lib/theme';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function SegmentedNav({
  label,
  activeId,
  children,
}: {
  label: string;
  activeId: string;
  children: ReactNode;
}) {
  const { themeId } = useTheme();
  const segmented = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  useBrowserLayoutEffect(() => {
    const container = segmented.current;
    const indicator = pill.current;
    const active = container?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!container || !active) return;

    const sync = () => {
      const left = active.offsetLeft;
      const width = active.offsetWidth;
      if (indicator) {
        indicator.style.transform = `translate3d(${left}px, 0, 0)`;
        indicator.style.width = `${width}px`;
        indicator.dataset.ready = 'true';
      }
      // Reveal a deep-linked tab without scrolling the page vertically.
      if (
        left < container.scrollLeft ||
        left + width > container.scrollLeft + container.clientWidth
      ) {
        container.scrollLeft = left - (container.clientWidth - width) / 2;
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(sync);
      observer.observe(container);
      observer.observe(active);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
    };
  }, [themeId, activeId]);

  return (
    <nav
      ref={segmented}
      aria-label={label}
      className="wormhole-segmented relative inline-flex w-fit max-w-full shrink-0 overflow-x-auto border border-line text-xs"
    >
      {isWormholeTheme(themeId) && (
        <span ref={pill} aria-hidden="true" className="wormhole-segmented-pill" />
      )}
      {children}
    </nav>
  );
}
