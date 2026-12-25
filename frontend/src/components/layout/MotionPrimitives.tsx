import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeLoading } from '../../lib/api';

type ProgressPhase = 'idle' | 'loading' | 'finishing' | 'fading';

/**
 * Luminous left-to-right white progress glow along the bottom rim of the navbar
 * (or fixed at the viewport top on admin routes) on every tab switch and API load.
 */
export function TopProgressBar({ variant = 'fixed' }: { variant?: 'navbar' | 'fixed' }) {
  const { key: locationKey } = useLocation();
  const [phase, setPhase] = useState<ProgressPhase>('idle');
  const [progress, setProgress] = useState(0);
  const controllerRef = useRef<{ triggerRouteSweep: () => void } | null>(null);
  const lastKeyRef = useRef(locationKey);

  useEffect(() => {
    let currentPhase: ProgressPhase = 'idle';
    let pending = 0;
    let trickleTimer: ReturnType<typeof setInterval> | null = null;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    let rafA: number | null = null;
    let rafB: number | null = null;

    const clearTimers = () => {
      if (trickleTimer) {
        clearInterval(trickleTimer);
        trickleTimer = null;
      }
      if (fadeTimer) {
        clearTimeout(fadeTimer);
        fadeTimer = null;
      }
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      if (rafA !== null) {
        cancelAnimationFrame(rafA);
        rafA = null;
      }
      if (rafB !== null) {
        cancelAnimationFrame(rafB);
        rafB = null;
      }
    };

    const startTrickle = () => {
      if (trickleTimer) clearInterval(trickleTimer);
      trickleTimer = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 90) return prev;
          return Math.min(90, prev + Math.max(1.2, (90 - prev) * 0.2));
        });
      }, 240);
    };

    const scheduleFadeOut = (delayMs: number) => {
      fadeTimer = setTimeout(() => {
        fadeTimer = null;
        currentPhase = 'fading';
        setPhase('fading');
        resetTimer = setTimeout(() => {
          resetTimer = null;
          currentPhase = 'idle';
          setPhase('idle');
          setProgress(0);
        }, 360);
      }, delayMs);
    };

    const beginLoading = (forceRestart: boolean) => {
      if (fadeTimer) {
        clearTimeout(fadeTimer);
        fadeTimer = null;
      }
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      if (!forceRestart && currentPhase === 'loading') return;

      clearTimers();
      const needsReset = forceRestart || currentPhase === 'idle' || currentPhase === 'fading';
      if (needsReset) {
        currentPhase = 'idle';
        setPhase('idle');
        setProgress(0);
      }

      rafA = requestAnimationFrame(() => {
        rafA = null;
        currentPhase = 'loading';
        setPhase('loading');
        rafB = requestAnimationFrame(() => {
          rafB = null;
          if (currentPhase !== 'loading') return;
          if (pending > 0) {
            setProgress(28);
            startTrickle();
          } else {
            currentPhase = 'finishing';
            setPhase('finishing');
            setProgress(100);
            scheduleFadeOut(460);
          }
        });
      });
    };

    const finishLoading = () => {
      if (currentPhase !== 'loading') return;
      clearTimers();
      currentPhase = 'finishing';
      setPhase('finishing');
      rafA = requestAnimationFrame(() => {
        rafA = null;
        setProgress(100);
      });
      scheduleFadeOut(440);
    };

    controllerRef.current = {
      triggerRouteSweep: () => beginLoading(true),
    };

    const unsubscribe = subscribeLoading((pendingCount) => {
      pending = pendingCount;
      if (pendingCount > 0) {
        beginLoading(false);
      } else {
        finishLoading();
      }
    });

    return () => {
      controllerRef.current = null;
      clearTimers();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (lastKeyRef.current === locationKey) return;
    lastKeyRef.current = locationKey;
    if (variant === 'navbar') {
      controllerRef.current?.triggerRouteSweep();
    }
  }, [locationKey, variant]);

  const visible = phase === 'loading' || phase === 'finishing';
  const containerClass =
    variant === 'navbar'
      ? 'nav-loading-glow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]'
      : 'nav-loading-glow nav-loading-glow--fixed pointer-events-none fixed inset-x-0 top-0 z-50 h-3 overflow-hidden';

  return (
    <div
      aria-hidden="true"
      data-phase={phase}
      className={`${containerClass} ${visible ? 'opacity-100' : 'opacity-0'}`}
    >
      <div
        className="nav-loading-beam"
        style={{ transform: `translate3d(${progress - 100}%, 0, 0)` }}
      >
        <span className="nav-loading-bloom" />
        <span className="nav-loading-edge" />
        <span className="nav-loading-spark" />
      </div>
    </div>
  );
}

/**
 * Apple-style IntersectionObserver progressive reveal with gentle rise,
 * micro blur-to-sharp, and customizable stagger delay.
 */
export function Reveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`${visible ? 'reveal-visible' : 'reveal-hidden'} ${className}`}
    >
      {children}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`apple-shimmer ${className}`} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <div className="space-y-4 border-b border-line px-6 py-10 sm:px-10">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-3.5 w-96 max-w-full" />
      </div>
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 p-6 sm:px-8">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="divide-y divide-line-subtle">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
            <div className="space-y-2">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
